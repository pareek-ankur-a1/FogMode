// Times are Unix milliseconds. Durations in the passenger settings are minutes.
const minute = 60_000

export type Departure = {
  id: string
  scheduled: number
  estimated?: number
  track: string
  walkMinutes: number
  cancelled?: boolean
  departed?: boolean
}

export type Journey = {
  now: number
  arrival?: number
  updatedAt?: number
  actualArrival?: number
  extraMinutes: number
  connection: Departure
  // Direct services to the same destination, already filtered by stop order.
  alternatives: Departure[]
}

export function assess(trip: Journey) {
  const { now, connection, extraMinutes, actualArrival, updatedAt } = trip
  const arrival = actualArrival ?? trip.arrival
  const stale = actualArrival == null && (updatedAt == null || updatedAt > now ||
    now - updatedAt > 3 * minute || arrival == null || arrival < now)

  function evaluate(train: Departure) {
    // Allow one minute for boarding in addition to the walk.
    const transfer = (train.walkMinutes + extraMinutes + 1) * minute
    const departure = train.estimated ?? train.scheduled
    const deadline = departure - transfer
    const margin = arrival == null ? null : (deadline - arrival) / minute
    return { ...train, departure, deadline, margin, scheduledDeadline: train.scheduled - transfer }
  }

  const main = evaluate(connection)
  const dependsOnDelay = arrival != null && arrival > main.scheduledDeadline
  function status() {
    if (main.cancelled) return 'Cancelled'
    if (main.departed) return 'Departed'
    if (stale || main.margin == null || main.departure <= now) return 'Uncertain'
    if (main.margin < 0) return 'At risk'
    if (main.margin < 3 || dependsOnDelay) return 'Tight'
    return 'On track'
  }

  const options = trip.alternatives.map(evaluate)
    .filter(t => t.id !== main.id && !t.cancelled && !t.departed && t.departure > now)
    .sort((a, b) => a.departure - b.departure)
  const state = status()
  const backup = state === 'Uncertain' || stale ? undefined :
    options.find(t => t.margin != null && t.margin >= 3 && arrival! <= t.scheduledDeadline)
    ?? options.find(t => t.margin != null && t.margin >= 0)
  return { main, state, backup, nextScheduled: options[0], stale }
}
