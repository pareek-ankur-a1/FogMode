import test from 'node:test'
import assert from 'node:assert/strict'
import { estimateCommunity, type Fix } from '../src/community.ts'
import { evaluateSelection, type Selection } from '../src/assessment.ts'
import { observation } from '../src/monitor.ts'

const minute = 60000
const now = Date.parse('2026-12-18T15:48:00Z')
const id = '2026-12-18#160'
const stations = ['A','B','C','D'].map((code,index)=>({
  name:code,code,latitude:60+index*0.1,longitude:25
}))
const stop = (station:string, type:'ARRIVAL'|'DEPARTURE', offset:number) => ({
  station,type,scheduled:now+offset*minute,plannedTrack:'1',cancelled:false,
  unknownDelay:false,estimated:null as number|null,actual:null as number|null
})
const target = stop('C','ARRIVAL',12)
const train = {
  id,date:'2026-12-18',number:160,label:'IC 160',version:1,cancelled:false,
  stops:[stop('A','DEPARTURE',-18),stop('B','ARRIVAL',-8),stop('B','DEPARTURE',-7),
    target,stop('C','DEPARTURE',13),stop('D','ARRIVAL',20)]
}
function ride(session:string, skew=0):Fix[] {
  return [0,1].map(i=>({trainId:id,session,latitude:stations[i].latitude,longitude:25,
    accuracy:15,at:now+(i-1)*10*minute+skew}))
}
const estimate = (fixes:Fix[]) => estimateCommunity(train,target,stations,fixes,now)
const fixes = ride('one')
const single = estimate(fixes)!
const first:Selection = {
  path:'',leg:{...train,departure:train.stops[0],arrival:target},
  services:[],fetchedAt:now-6*minute,observedAt:now-6*minute,failed:true
}
const second:Selection = {
  ...first,leg:{...first.leg,id:'2026-12-18#2',departure:stop('C','DEPARTURE',22),arrival:stop('D','ARRIVAL',35)},
  failed:false,fetchedAt:now,observedAt:now
}

test('carry delay to a later station, limiting repeated fixes to one vote without location data',()=>{
  assert.deepEqual(estimate([...fixes,...fixes].reverse()),{
    trainId:id,station:'C',type:'ARRIVAL',scheduled:target.scheduled,at:target.scheduled+8*minute,
    observedAt:now,contributors:1,confidence:'low'
  })
})

test('consistent sessions support a median, conflicting reports without a majority fail closed',()=>{
  const agreed = estimate([...fixes,...ride('two',-10000),...ride('three',-120000)])!
  assert.equal(agreed.confidence,'moderate')
  assert.equal(agreed.contributors,2)
  assert.equal(agreed.at,target.scheduled+8*minute-5000)
  assert.equal(estimate([...fixes,...ride('other',-120000)]),undefined)
})

test('reject isolated, stationary, reverse, inaccurate, expired and wrong-run observations',()=>{
  const [a,b] = fixes
  for (const pair of [
    [b], [{...b,at:a.at},b], [{...b,at:a.at},{...a,at:b.at}],
    [a,{...b,accuracy:100}], [a,{...b,latitude:NaN}], [a,{...b,at:now+1}],
    [{...a,at:now-1000},b], ride('old',-120001),
    [a,{...b,trainId:'2026-12-17#160'}], [a,{...b,session:'someone else'}]
  ]) assert.equal(estimate(pair),undefined)
})

test('cannot infer departure from the origin, cancelled runs, or stops with actual times',()=>{
  for (const t of [train.stops[0],{...target,cancelled:true},{...target,actual:now}])
    assert.equal(estimateCommunity(train,t,stations,fixes,now),undefined)
  assert.equal(estimateCommunity({...train,cancelled:true},target,stations,fixes,now),undefined)
  assert.equal(estimateCommunity(train,target,stations.slice(1),fixes,now),undefined)
})

test('repeated station fixes cannot refresh an expired arrival',()=>{
  assert.equal(estimate([fixes[0],{...fixes[1],at:now-3*minute},fixes[1]]),undefined)
})

test('a recent single session can warn on stale inbound data but cannot confirm recovery',()=>{
  const result = evaluateSelection(first,second,5,now,[single])
  assert.equal(result.inbound.label,'Community')
  assert.equal(result.state,'At risk')
  assert.equal(result.margin,-8)
  assert.equal(observation(first,second,result,now).fresh,false)
  for(const invalid of [{...single,observedAt:now-120001},{...single,trainId:'x'},{...single,station:'B'}])
    assert.equal(evaluateSelection(first,second,5,now,[invalid]).state,'Uncertain')
})

test('a delayed connecting train never gives an all-clear from community evidence',()=>{
  const departure = train.stops[4]
  const outgoing = estimateCommunity(train,departure,stations,fixes,now)!
  const incoming = {...second,leg:{...second.leg,arrival:stop('C','ARRIVAL',10)}}
  const connection = {...first,leg:{...first.leg,departure}}
  const result = evaluateSelection(incoming,connection,5,now,[outgoing])
  assert.equal(result.outbound.label,'Community')
  assert.equal(result.state,'Tight')
  assert.equal(result.margin,1)
})

test('restored official estimates, actual arrivals and cancellations take precedence',()=>{
  const current = {...first,failed:false,observedAt:now,fetchedAt:now}
  for(const arrival of [{...target,actual:now},{...target,estimated:target.scheduled}]){
    const restored = {...current,leg:{...current.leg,arrival}}
    assert.equal(evaluateSelection(restored,second,5,now,[single]).community,false)
  }
  const cancelled = {...first,leg:{...first.leg,cancelled:true}}
  assert.equal(evaluateSelection(cancelled,second,5,now,[single]).state,'Journey disrupted')
})
