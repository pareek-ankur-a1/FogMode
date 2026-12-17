import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluateSelection, updateSelection, type Selection } from '../src/assessment.ts'

const now = Date.parse('2026-12-17T12:00:00Z')
const min = 60000
function selection(id:string, start:number): Selection {
  const departure = {
    type:'DEPARTURE' as const, station:'TKL', plannedTrack:'2', scheduled:now + start*min,
    estimated:now + start*min, actual:null, cancelled:false, unknownDelay:false
  }
  const arrival = {...departure, type:'ARRIVAL' as const, scheduled:now+(start+10)*min,estimated:now+(start+10)*min}
  const leg = {id,departure,arrival,version:2,number:123,label:'IC',date:'2026-12-17',cancelled:false}
  return {leg,services:[leg],path:'/api/trains',observedAt:now,fetchedAt:now}
}
const first = selection('1',0)
const second = selection('2',20)
const later = selection('3',30)
second.services.push(later.leg)

test('walking changes the margin and backup ranking',()=>{
  assert.equal(evaluateSelection(first,second,5,now).margin,4)
  const risk = evaluateSelection(first,second,10,now)
  assert.equal(risk.state,'At risk')
  assert.equal(risk.alternative?.id,'3')
  assert.equal(risk.backup?.margin,9)
})

test('unchanged estimates age across successful fetches and older versions are ignored',()=>{
  const fresh = updateSelection(first,[{...first.leg,version:3}],now+2*min,'arrival')
  assert.equal(fresh.observedAt,now)
  const result = evaluateSelection(fresh,second,5,now+2*min)
  assert.equal(result.margin,3)
  const old = updateSelection(fresh,[first.leg],now+3*min,'arrival')
  assert.equal(old.failed,true)
  assert.equal(old.leg.version,3)
})

test('missing inbound and stale outbound independently suppress confidence',()=>{
  const missing = updateSelection(first,[],now,'arrival')
  assert.equal(evaluateSelection(missing,second,5,now).state,'Uncertain')
  const stale = evaluateSelection(first,{...second,observedAt:now-4*min},5,now)
  assert.equal(stale.outbound.label,'Stale')
  assert.equal(stale.margin,null)
  assert.equal(stale.backup,undefined)
})

test('a vanished forecast preserves the previous estimate but removes the margin',()=>{
  const row = {...first.leg,arrival:{...first.leg.arrival,estimated:null}}
  const missing = updateSelection(first,[row],now+min,'arrival')
  assert.equal(missing.leg.arrival.estimated,first.leg.arrival.estimated)
  assert.equal(evaluateSelection(missing,second,5,now+min).margin,null)
  const restored = updateSelection(missing,[first.leg],now+min,'arrival')
  assert.equal(evaluateSelection(restored,second,5,now+min).margin,4)
})

test('explicit unknown delay is different from a scheduled future train',()=>{
  const arrival = {...first.leg.arrival,estimated:null}
  const scheduled = {...first,leg:{...first.leg,arrival}}
  assert.equal(evaluateSelection(scheduled,second,5,now).projected,true)
  arrival.unknownDelay=true
  assert.equal(evaluateSelection(scheduled,second,5,now).state,'Uncertain')
})

test('inbound cancellation requires replanning, outbound cancellation offers the backup',()=>{
  const disrupted = evaluateSelection({...first,leg:{...first.leg,cancelled:true}},second,5,now)
  assert.equal(disrupted.state,'Journey disrupted')
  assert.equal(disrupted.alternative,undefined)
  const cancelled = evaluateSelection(first,{...second,leg:{...second.leg,cancelled:true}},5,now)
  assert.equal(cancelled.state,'Cancelled')
  assert.equal(cancelled.alternative?.id,'3')
})

test('a confirmed arrival survives a missing actual time on refresh',()=>{
  const confirmed = {...first.leg,arrival:{...first.leg.arrival,actual:now}}
  const updated = updateSelection(first,[confirmed],now,'arrival')
  const missing = updateSelection(updated,[first.leg],now+min,'arrival')
  assert.equal(missing.leg.arrival.actual,now)
})
