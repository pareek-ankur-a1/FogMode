import { z } from 'zod'
import { route, stations, trains } from './railway.ts'

const base = 'https://rata.digitraffic.fi/api/v1/'
const code = z.string().trim().toUpperCase().regex(/^[A-ZÄÖÅ0-9]{1,8}$/u)
const search = z.object({ from: code, to: code, date: z.iso.date() })
  .refine(q => q.from !== q.to)
const failure = (status: number, error: string) => ({ status, body: { error } })

export function createApi(request = fetch) {
  // Share station metadata and simultaneous requests within one Node process.
  const pending = new Map<string, ReturnType<typeof download>>()
  let metadata: { fetchedAt: number, data: ReturnType<typeof stations> } | undefined

  function load(path: string, parse: (json: unknown) => unknown) {
    const existing = pending.get(path)
    if (existing) return existing
    const result = download(path, parse).finally(() => pending.delete(path))
    pending.set(path, result)
    return result
  }

  async function download(path: string, parse: (json: unknown) => unknown) {
    const isMetadata = path === 'metadata/stations'
    if (isMetadata && metadata && Date.now() - metadata.fetchedAt < 86400000)
      return { status: 200, body: metadata }
    try {
      const result = await request(base + path, {
        headers: { 'Digitraffic-User': 'FogMode/0.1', 'Accept-Encoding': 'gzip' },
        signal: AbortSignal.timeout(10000)
      })
      if (result.status === 429) return failure(503, 'Railway rate limit reached. Try again later.')
      if (!result.ok) return failure(502, 'Railway service unavailable')
      const json = await result.json()
      const fetchedAt = Date.now()
      if (isMetadata) {
        metadata = { fetchedAt, data: stations(json) }
        return { status: 200, body: metadata }
      }
      const data = parse(json)
      if (!data) return failure(404, 'Passenger train not found')
      return { status: 200, body: { fetchedAt, data } }
    } catch (error) {
      if (error instanceof Error && error.name === 'TimeoutError')
        return failure(504, 'Railway request timed out')
      return failure(502, 'Could not read railway data')
    }
  }

  return async (url: URL) => {
    if (url.pathname === '/api/stations') return load('metadata/stations', stations)
    if (url.pathname === '/api/trains') {
      const query = search.safeParse(Object.fromEntries(url.searchParams))
      if (!query.success) return failure(400, 'Provide different from and to station codes and a YYYY-MM-DD date')
      const { from, to, date } = query.data
      const path = 'live-trains/station/' + encodeURIComponent(from) + '/' + encodeURIComponent(to)
      return load(path + '?departure_date=' + date, json => route(json, from, to))
    }
    const match = /^\/api\/trains\/([^/]+)\/([1-9]\d{0,4})$/.exec(url.pathname)
    if (match) {
      const [, date, number] = match
      if (!z.iso.date().safeParse(date).success) return failure(400, 'Invalid train date')
      return load('trains/' + date + '/' + number, json =>
        trains(json).find(t => t.date === date && t.number === Number(number)))
    }
    return failure(404, 'Unknown endpoint')
  }
}
