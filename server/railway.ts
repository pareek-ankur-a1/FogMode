import { z } from 'zod'

const station = z.object({
  passengerTraffic: z.boolean(),
  stationName: z.string(),
  latitude: z.number().min(-90).max(90).nullish().catch(null),
  longitude: z.number().min(-180).max(180).nullish().catch(null),
  stationShortCode: z.string()
})

const timestamp = z.iso.datetime({ offset: true }).transform(value => Date.parse(value))
const stop = z.object({
  stationShortCode: z.string(),
  type: z.enum(['ARRIVAL', 'DEPARTURE']),
  commercialStop: z.boolean().optional(),
  commercialTrack: z.string().optional(),
  scheduledTime: timestamp,
  liveEstimateTime: timestamp.optional(),
  actualTime: timestamp.optional(),
  cancelled: z.boolean(),
  unknownDelay: z.boolean().optional()
})

const train = z.object({
  departureDate: z.iso.date(),
  trainNumber: z.number().int(),
  trainType: z.string(),
  commuterLineID: z.string().optional(),
  trainCategory: z.string(),
  version: z.number().int(),
  cancelled: z.boolean(),
  timeTableRows: z.array(stop)
})

export function stations(data: unknown) {
  return station.array().parse(data)
    .filter(s => s.passengerTraffic)
    .map(s => ({
      code: s.stationShortCode, name: s.stationName,
      latitude: s.latitude ?? null, longitude: s.longitude ?? null
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'fi'))
}

function normalize(t: z.infer<typeof train>) {
  return {
    id: t.departureDate + '#' + t.trainNumber,
    date: t.departureDate,
    number: t.trainNumber,
    label: t.commuterLineID || t.trainType + ' ' + t.trainNumber,
    version: t.version,
    cancelled: t.cancelled,
    stops: t.timeTableRows.filter(row => row.commercialStop).map(row => ({
      station: row.stationShortCode,
      type: row.type,
      plannedTrack: row.commercialTrack?.trim() || null,
      scheduled: row.scheduledTime,
      estimated: row.unknownDelay ? null : row.liveEstimateTime ?? null,
      actual: row.actualTime ?? null,
      unknownDelay: row.unknownDelay ?? false,
      cancelled: row.cancelled
    }))
  }
}

export function trains(data: unknown) {
  return train.array().parse(data)
    .filter(t => ['Commuter', 'Long-distance'].includes(t.trainCategory))
    .map(normalize)
}

export function route(data: unknown, from: string, to: string) {
  return trains(data).flatMap(({ stops, ...service }) => {
    // A loop train may visit the same station twice. Preserve timetable order.
    const start = stops.findIndex(s => s.station === from && s.type === 'DEPARTURE')
    if (start < 0) return []
    const departure = stops[start]
    const arrival = stops.find((s, i) => i > start && s.station === to && s.type === 'ARRIVAL')
    if (!arrival) return []
    const cancelled = service.cancelled || departure.cancelled || arrival.cancelled
    return [{ ...service, cancelled, departure, arrival }]
  }).sort((a, b) => a.departure.scheduled - b.departure.scheduled)
}
