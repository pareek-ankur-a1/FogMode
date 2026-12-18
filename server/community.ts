import { z } from 'zod'
import { consensus, observationLifetime } from '../src/community.ts'

const trainId = z.string().regex(/^\d{4}-\d{2}-\d{2}#[1-9]\d{0,4}$/)
const report = z.strictObject({
  session:z.uuid(), trainId, at:z.int(), delay:z.int().min(0).max(180*60000), anchor:z.int()
})
const command = z.union([report,z.strictObject({session:z.uuid()})])
export const reportQuery = z.strictObject({trainId, scheduled:z.coerce.number().int().positive()})

export function parseCommand(body:unknown, now:number):z.infer<typeof command> | undefined {
  const parsed = command.safeParse(body)
  if (!parsed.success) return
  const row = parsed.data
  if ('trainId' in row && (row.at>now || now-row.at>observationLifetime ||
    Math.abs(row.anchor+row.delay-row.at)>10*60000)) return
  return row
}

// Ephemeral, single-process prototype. Only accept derived timings, never coordinates.
export function createReports() {
  const rows = new Map<string,z.infer<typeof report>>()
  function expire(now:number) {
    for (const [key,row] of rows) if (now-row.at>observationLifetime) rows.delete(key)
  }
  function submit(body:unknown,now:number) {
    expire(now)
    const row = parseCommand(body,now)
    if (!row) return 400
    if (!('trainId' in row)) {
      rows.delete(row.session)
      return 204
    }
    const old = rows.get(row.session)
    if (old && (row.trainId!==old.trainId || row.anchor<=old.anchor || row.at<=old.at)) return 409
    if (!old && rows.size>=500) return 429
    rows.set(row.session,row)
    return 204
  }
  function read(params:URLSearchParams,now:number) {
    expire(now)
    const q = reportQuery.parse(Object.fromEntries(params))
    return consensus([...rows.values()].filter(r=>r.trainId===q.trainId && r.anchor<q.scheduled)) ?? null
  }
  return {read,submit,expire}
}
