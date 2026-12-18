import type { stations, route } from '../server/railway.ts'

export type Station = Pick<ReturnType<typeof stations>[number], 'code'|'name'>
export type Leg = ReturnType<typeof route>[number]

const zone = { timeZone: 'Europe/Helsinki' }
const date = new Intl.DateTimeFormat('sv-SE', zone)
const clock = new Intl.DateTimeFormat('en-GB', {...zone, hour:'2-digit', minute:'2-digit'})
const precise = new Intl.DateTimeFormat('en-GB', {...zone, hour:'2-digit', minute:'2-digit', second:'2-digit'})
export const localDate = (ms: number) => date.format(ms)
export const time = (ms: number) => (ms % 60000 ? precise : clock).format(ms)
export function transfer(first: Leg, second: Leg) {
  return duration(second.departure.scheduled - first.arrival.scheduled)
}
export function duration(ms: number) {
  const seconds = Math.round(Math.abs(ms) / 1000)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  return [hours && hours + ' h', minutes && minutes + ' min', seconds % 60 && seconds % 60 + ' s']
    .filter(Boolean).join(' ') || '0 min'
}
export const nextDay = (day: string) => new Date(Date.parse(day) + 86400000).toISOString().slice(0,10)

export function name(s: Station) {
  return s.code === 'LEN' ? 'Helsinki Airport (Lentoasema)' : s.name.replace(/ asema$/, '')
}
export const display = (s: Station) => name(s) + ' · ' + s.code
export function resolve(list: Station[], input: string) {
  const key = input.trim().toUpperCase()
  if (key === 'HELSINKI AIRPORT') return list.find(s => s.code === 'LEN')
  const matches = list.filter(s => [display(s), name(s), s.name, s.code].some(v => v.toUpperCase() === key))
  return matches.length === 1 ? matches[0] : undefined
}

export function selectable(leg: Leg, now: number, first?: Leg) {
  if (leg.cancelled || leg.arrival.actual != null) return false
  if (!first) {
    // A passenger may already be on the inbound train.
    return leg.arrival.unknownDelay || (leg.arrival.estimated ?? leg.arrival.scheduled) > now
  }
  return leg.id !== first.id && leg.departure.actual == null &&
    leg.departure.scheduled > first.arrival.scheduled &&
    (leg.departure.unknownDelay || (leg.departure.estimated ?? leg.departure.scheduled) > now)
}
