import { estimateCommunity } from './community.ts'
import { evaluateSelection, type Selection } from './assessment.ts'

const minute = 60000
const six = Date.parse('2026-12-17T16:00:00Z')
const now = six - 2*minute
export const initial = { inbound:7, outbound:0, extra:0, track:'5', feed:'Fresh', cancelled:false, riders:0 }

function stop(station:string,type:'ARRIVAL'|'DEPARTURE',offset:number,delay=0,track='2') {
  return { station,type,scheduled:six+offset*minute,estimated:six+(offset+delay)*minute,
    plannedTrack:track || null, actual:null,unknownDelay:false,cancelled:false }
}

function service(offset:number,delay=0,track='5') {
  return { id:'demo-'+offset, date:'2026-12-17', number:offset, label:'I', version:1, cancelled:false,
    departure:stop('TKL','DEPARTURE',offset,delay,track),arrival:stop('LEN','ARRIVAL',offset+8) }
}

// Local fixtures only. No device permission, network reports or real train IDs.
export function simulate(settings:typeof initial) {
  const {inbound,outbound,track,extra,cancelled,feed,riders} = settings
  const snapshot = {path:'',fetchedAt:now,observedAt:now,services:[]}
  const first:Selection = {...snapshot,observedAt:feed==='Stale'?now-6*minute:now,leg:{...service(1),label:'IC',
    departure:stop('TPE','DEPARTURE',-80),arrival:stop('TKL','ARRIVAL',0,inbound)}}
  const second:Selection = {...snapshot,observedAt:feed==='Outgoing'?now-6*minute:now,
    leg:{...service(12,outbound,track),cancelled},services:[22,32,42].map(offset=>service(offset))}
  const outgoing = feed==='Outgoing'
  const leg = outgoing ? second.leg : first.leg
  const target = outgoing ? leg.departure : leg.arrival
  const delay = outgoing ? 10 : 8
  const origin = stop('A','DEPARTURE',-13-delay)
  const anchor = stop('B','ARRIVAL',-3-delay)
  const stations = ['A','B','TKL'].map((code,i)=>({code,name:code,latitude:60+i*0.1,longitude:25}))
  const fixes = Array.from({length:riders},(_,i)=>[origin,anchor].map((s,j)=>({
    ...stations[j],session:'demo'+i,trainId:leg.id,accuracy:15,
    at:s.scheduled+delay*minute+(i-(riders-1)/2)*5000
  }))).flat()
  const estimate = estimateCommunity({...leg,stops:[origin,anchor,target]},target,stations,fixes,now)
  // The simulator's extra-time slider applies to each service's own platform walk.
  return evaluateSelection(first,second,{extraMinutes:extra},now,estimate?[estimate]:[])
}
