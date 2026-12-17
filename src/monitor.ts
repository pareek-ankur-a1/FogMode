import type { evaluateSelection, Selection } from './assessment.ts'
import { duration, time } from './journey.ts'

const minute = 60000
type Assessment = ReturnType<typeof evaluateSelection>

export function observation(first: Selection, second: Selection, result: Assessment, now: number) {
  const departure = second.leg.departure
  const deadline = Math.min(departure.scheduled, result.outbound.at) - (result.walk.minutes + 1) * minute
  const backup = result.backup && result.alternative
  return {
    journey: first.leg.id + '/' + second.leg.id,
    now, deadline, state:result.state, margin:result.margin, projected:result.projected,
    checkedAt: Math.min(first.fetchedAt,second.fetchedAt),
    fresh: !result.projected && !first.failed && !second.failed &&
      ['Actual','Estimated'].includes(result.inbound.label) && result.outbound.label === 'Estimated',
    tracks: (first.leg.arrival.plannedTrack || '?') + ' → ' + (departure.plannedTrack || '?'),
    backup: backup ? backup.label + ' at ' + time(backup.departure.scheduled) : null,
    expiresAt: Math.max(departure.scheduled,result.outbound.at) + 60 * minute
  }
}

export type Observation = ReturnType<typeof observation>
type Notice = { at:number, title:string, detail:string }
export type Monitor = {
  journey:string
  level:number
  warnedUnknown:boolean
  tracks:string
  backup:string | null
  pending?: { kind:'tight'|'recovery', since:number }
  history:Notice[]
  stopped?:string
}

export function pollInterval(event:Observation) {
  return event.state === 'On track' && event.deadline - event.now > 30 * minute ? 2 * minute : minute
}

// One observation can come from a network response, a clock tick or a preference change.
// Only a separate, sufficiently spaced fetch can confirm a pending warning or recovery.
export function advance(previous:Monitor | undefined, event:Observation):Monitor {
  const { journey, state, now, checkedAt, tracks, backup, margin } = event
  const old:Monitor = previous?.journey === journey ? previous :
    { journey, level:0, warnedUnknown:false, tracks, backup, history:[] }
  if (old.stopped) return old
  const next:Monitor = {...old, tracks, pending:undefined}
  const near = event.deadline - now <= 10 * minute
  const plan = backup ? ' Backup service: ' + backup + '.' : ' Check station boards.'
  const changes:string[] = []
  if (tracks !== old.tracks) changes.push('Planned tracks changed to ' + tracks + '.')
  if (state !== 'Uncertain') {
    if (old.level && old.backup && old.backup !== backup) changes.push('Previous backup no longer recommended.')
    next.backup = backup
  }
  function notify(title:string, detail:string) {
    const notice = {at:now, title, detail:[detail,...changes].join(' ').trim()}
    next.history = [notice,...old.history].slice(0,10)
  }
  function confirmed(kind:'tight'|'recovery') {
    next.pending = old.pending?.kind === kind ? old.pending : {kind,since:checkedAt}
    return checkedAt - next.pending.since >= minute
  }

  if (state === 'Departed' || state === 'Cancelled' || state === 'Journey disrupted') {
    next.stopped = state
    if (state === 'Journey disrupted') notify('Inbound train cancelled','Choose a new first train.')
    else if (state === 'Cancelled') notify('Connecting train cancelled',plan)
    else notify('Connecting train departed','If you did not board, check later services.' + (backup ? plan : ''))
    return next
  }
  if (now >= event.expiresAt) {
    next.stopped = 'Monitoring expired'
    notify(next.stopped,'Departure unconfirmed. Check station boards.')
    return next
  }

  if (state === 'Uncertain') {
    if (!old.warnedUnknown && (near || old.level > 0)) {
      next.warnedUnknown = true
      notify('Timing uncertain','Check station boards before changing platforms.')
    }
  } else if (state === 'At risk' && old.level < 2 && margin != null) {
    next.level = 2
    notify('Connection at risk', (event.projected ? 'Projected ' : 'Estimated ') +
      duration(margin * minute) + ' short.' + plan)
  } else if (state === 'Tight' && old.level === 0) {
    if (near || confirmed('tight')) {
      next.level = 1
      next.pending = undefined
      notify('Tight connection','Allow time to change platforms.' + plan)
    }
  } else if (state === 'On track' && (old.level || old.warnedUnknown) &&
    event.fresh && margin != null && margin >= 5 && confirmed('recovery')) {
    next.level = 0
    next.warnedUnknown = false
    next.pending = undefined
    notify('Connection recovered','Two checks show at least five minutes spare.')
  }
  if (changes.length && next.history === old.history)
    notify('Journey update', backup ? 'Backup service: ' + backup + '.' : '')
  return next
}
