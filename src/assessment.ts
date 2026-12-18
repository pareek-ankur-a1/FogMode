import { assess } from './connection.ts'
import type { Leg } from './journey.ts'
import { estimateWalk, type WalkPreference } from './walk.ts'
import { observationLifetime, type CommunityEstimate } from './community.ts'

const minute = 60000
export type Selection = {
  leg: Leg
  services: Leg[]
  path: string
  fetchedAt: number
  observedAt: number
  failed?: boolean
}

// Observation age is a lower bound. Fintraffic's REST estimates have no generation timestamp.
export function updateSelection(old: Selection, rows: Leg[], fetchedAt: number, side: 'arrival' | 'departure'): Selection {
  const leg = rows.find(t => t.id === old.leg.id)
  const before = old.leg[side]
  if (!leg || leg.version < old.leg.version || fetchedAt < old.fetchedAt ||
    (before.actual != null && leg[side].actual == null)) return {...old, failed:true}
  const after = leg[side]
  // A disappearing forecast is a data gap, not evidence of an on-time train.
  if (before.estimated != null && after.estimated == null && after.actual == null &&
    !after.unknownDelay && !leg.cancelled) return {...old,failed:true}
  const changed = before.estimated !== after.estimated || before.actual !== after.actual ||
    before.unknownDelay !== after.unknownDelay || before.scheduled !== after.scheduled
  return { leg, services:rows, path:old.path, fetchedAt,
    observedAt: changed ? fetchedAt : old.observedAt }
}

function evidence(selection: Selection, side: 'arrival' | 'departure', now: number) {
  const stop = selection.leg[side]
  const age = now - selection.observedAt
  const at = stop.actual ?? stop.estimated ?? stop.scheduled
  if (stop.actual != null) return {at, label:'Actual', uncertain:false, buffer:0}
  if (stop.unknownDelay) return {at, label:'Delay unknown', uncertain:true, buffer:0}
  if (selection.failed || at <= now || age < 0 || (now - selection.fetchedAt > 3*minute && stop.estimated == null))
    return {at, label:'Unconfirmed', uncertain:true, buffer:0}
  if (stop.estimated == null) return {at, label:'Schedule only', uncertain:false, buffer:0}
  // Beyond three minutes we withhold the margin instead of extrapolating further.
  const buffer = age > 90000 && age <= 3*minute ? 1 : 0
  const label = age > 10*minute ? 'Expired' : age > 3*minute ? 'Stale' : buffer ? 'Aging' : 'Estimated'
  return {at, label, uncertain:age > 3*minute, buffer}
}

export type TimingReading = ReturnType<typeof evidence> & {community?:CommunityEstimate}

function chooseTiming(selection:Selection, side:'arrival'|'departure', now:number,
  estimates:CommunityEstimate[]):TimingReading {
  const official = evidence(selection,side,now)
  const stop = selection.leg[side]
  if (selection.leg.cancelled || stop.cancelled || stop.actual != null ||
    (!official.uncertain && stop.estimated != null)) return official
  const fallback = estimates.find(e=>e.trainId===selection.leg.id && e.station===stop.station &&
    e.type===stop.type && e.scheduled===stop.scheduled && e.observedAt<=now &&
    now-e.observedAt<=observationLifetime && e.at>now && e.contributors>0)
  if (!fallback) return official
  // Keep the inferred time separate from the caution added for decision-making.
  return {at:fallback.at,label:'Community',uncertain:false,
    buffer:fallback.confidence === 'low' ? 4 : 2, community:fallback}
}

export function evaluateSelection(first: Selection, second: Selection, preference: WalkPreference, now: number,
  estimates:CommunityEstimate[] = []) {
  const inbound = chooseTiming(first, 'arrival', now, estimates)
  const outbound = chooseTiming(second, 'departure', now, estimates)
  const arrival = first.leg.arrival
  const departure = second.leg.departure
  const walkFor = (leg: Leg) => estimateWalk(arrival.station, arrival.plannedTrack, leg.departure.plannedTrack, preference)
  const uncertain = inbound.uncertain || outbound.uncertain
  const community = inbound.label === 'Community' || outbound.label === 'Community'
  const projected = community || inbound.label === 'Schedule only' || outbound.label === 'Schedule only'
  const disrupted = first.leg.cancelled && arrival.actual == null
  const asDeparture = (t: Leg) => ({
    id:t.id, scheduled:t.departure.scheduled, estimated:t.departure.estimated ?? undefined,
    track:t.departure.plannedTrack || 'unknown', walkMinutes:walkFor(t).minutes,
    cancelled:t.cancelled, departed:t.departure.actual != null
  })
  const later = second.services.filter(t => t.id !== first.leg.id && !t.departure.unknownDelay &&
    t.departure.scheduled > departure.scheduled && t.departure.scheduled > now)
  // Only discount a predicted delay. Never move an on-time departure earlier.
  const discount = Math.min(Math.max(0, outbound.at - departure.scheduled), outbound.buffer * minute)
  const result = assess({
    now, arrival:inbound.at + inbound.buffer * minute, actualArrival:arrival.actual ?? undefined,
    updatedAt:inbound.uncertain ? undefined : inbound.community?.observedAt ?? first.fetchedAt,
    extraMinutes:0, connection:{...asDeparture(second.leg), estimated:outbound.at - discount},
    alternatives:later.map(t => ({...asDeparture(t),
      estimated:Math.min(t.departure.estimated ?? Infinity,t.departure.scheduled)}))
  })
  const state = disrupted ? 'Journey disrupted'
    : second.leg.cancelled || departure.actual != null ? result.state
    : uncertain ? 'Uncertain'
    : outbound.label === 'Community' && result.state === 'On track' ? 'Tight' : result.state
  const margin = uncertain || disrupted || second.leg.cancelled || departure.actual != null
    ? null : result.main.margin
  const backup = disrupted || uncertain || second.failed ? undefined : result.backup
  const candidate = backup ?? (uncertain && !disrupted && !second.failed ? result.nextScheduled : undefined)
  const alternative = later.find(t => t.id === candidate?.id)
  return {state, inbound, outbound, community, projected, margin, alternative, backup, walk:walkFor(second.leg),
    allowance:inbound.buffer * minute + discount, disrupted}
}
