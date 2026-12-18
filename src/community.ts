import type { stations, trains } from '../server/railway.ts'

export type Train = ReturnType<typeof trains>[number]
type Stop = Train['stops'][number]
export type Station = ReturnType<typeof stations>[number]
type Point = { latitude:number, longitude:number }
export type Fix = Point & {
  trainId:string
  session:string
  at:number
  accuracy:number // metres
}

// No contributor identifiers or passenger coordinates leave the estimator.
export type CommunityEstimate = {
  trainId:string
  station:string
  type:Stop['type']
  scheduled:number
  at:number
  observedAt:number
  contributors:number
  confidence:'low'|'moderate'
}

const minute = 60000
export const observationLifetime = 2 * minute
export type Progress = {delay:number, at:number, anchor:number}

export function consensus(samples: Progress[]) {
  if (!samples.length) return
  const centre = median(samples.map(s=>s.delay))
  const agreed = samples.filter(s=>Math.abs(s.delay-centre)<=minute)
  const delays = agreed.map(s=>s.delay)
  if (agreed.length <= samples.length/2 || Math.max(...delays)-Math.min(...delays) > minute) return
  return {
    delay:median(delays), observedAt:Math.min(...agreed.map(s=>s.at)),
    contributors:agreed.length, confidence:agreed.length === 1 ? 'low' as const : 'moderate' as const
  }
}
const radians = Math.PI / 180
function metres(a:Point,b:Point) {
  const lat = Math.sin((b.latitude - a.latitude)*radians/2)
  const lon = Math.sin((b.longitude - a.longitude)*radians/2)
  const h = lat*lat + Math.cos(a.latitude*radians)*Math.cos(b.latitude*radians)*lon*lon
  return 12742000 * Math.asin(Math.sqrt(Math.min(1,h)))
}

function median(values:number[]) {
  const sorted = [...values].sort((a,b)=>a-b)
  const middle = Math.floor(sorted.length/2)
  return (sorted[middle] + sorted[Math.floor((sorted.length-1)/2)])/2
}

// Use the complete train run, including stops before the user's boarding point.
// A fixed pair of consecutive station visits supplies direction and a delay sample.
export function estimateCommunity(train:Train, target:Stop, stations:Station[], fixes:Fix[],
  now:number):CommunityEstimate | undefined {
  const vote = consensus(stationProgress(train,target,stations,fixes,now) ?? [])
  if (!vote || target.scheduled + vote.delay <= now) return
  return {
    trainId:train.id, station:target.station, type:target.type, scheduled:target.scheduled,
    at:target.scheduled+vote.delay, observedAt:vote.observedAt,
    contributors:vote.contributors, confidence:vote.confidence
  }
}

export function stationProgress(train:Train, target:Stop, stations:Station[], fixes:Fix[], now:number) {
  const index = train.stops.findIndex(s=>s.station===target.station &&
    s.type===target.type && s.scheduled===target.scheduled)
  if (index < 0 || train.cancelled || target.cancelled || target.actual != null ||
    train.stops[index].cancelled || train.stops[index].actual != null) return

  const locations = new Map<string,Point>()
  for (const {code,latitude,longitude} of stations) {
    if (latitude != null && longitude != null) locations.set(code,{latitude,longitude})
  }
  const visits: {code:string, point?:Point, start:number, end:number}[] = []
  for (const stop of train.stops) {
    if (stop.cancelled) continue
    const last = visits.at(-1)
    if (last?.code === stop.station && stop.type === 'DEPARTURE') last.end = stop.scheduled
    else visits.push({code:stop.station,point:locations.get(stop.station),start:stop.scheduled,end:stop.scheduled})
  }
  const destination = visits.findIndex(v=>v.code===target.station &&
    (target.type==='ARRIVAL' ? v.start : v.end)===target.scheduled)
  if (destination < 2) return

  const groups = new Map<string,Fix[]>()
  for (const f of fixes) {
    if (f.trainId !== train.id || typeof f.session !== 'string' || !f.session.trim() || !Number.isSafeInteger(f.at) ||
        f.at > now || now-f.at > 30*minute || !(f.accuracy > 0 && f.accuracy <= 75) ||
        ![f.latitude,f.longitude,f.accuracy].every(Number.isFinite) ||
        !(Math.abs(f.latitude)<=90 && Math.abs(f.longitude)<=180)) continue
    const key = f.session.trim()
    const group = groups.get(key) ?? []
    group.push(f)
    groups.set(key,group)
  }

  const samples: Progress[] = []
  for (const group of groups.values()) {
    const ordered = group.sort((a,b)=>a.at-b.at)
    const latest = ordered.at(-1)!
    if (now-latest.at > observationLifetime) continue
    // Reject ambiguous station matches, including loops and the interchange itself.
    const matches = visits.filter(v=>v.point && metres(latest,v.point) <= 250)
    if (matches.length !== 1) continue
    const anchor = visits.indexOf(matches[0])
    if (anchor < 1 || anchor >= destination) continue
    const previous = visits[anchor-1]
    if (!previous.point) continue
    const prior = ordered.reverse().find(f=>f.at < latest.at && metres(f,previous.point!) <= 250)
    if (!prior) continue
    // A stationary phone must not keep renewing an arrival observation during a dwell.
    const arrival = ordered.filter(f=>f.at > prior.at && metres(f,matches[0].point!) <= 250).at(-1)!
    if (now-arrival.at > observationLifetime) continue
    const elapsed = arrival.at-prior.at
    const distance = metres(prior,arrival)
    if (distance < 500 || distance > 90*elapsed/1000) continue
    const delay = arrival.at - visits[anchor].start
    // Reject implausible dates and large timetable jumps between adjacent stops.
    if (delay < -2*minute || delay > 180*minute ||
        Math.abs(delay - (prior.at-previous.end)) > 10*minute) continue
    samples.push({delay:Math.max(0,delay),at:arrival.at,anchor:visits[anchor].end})
  }
  return samples
}
