import { createDispatch } from './dispatch.ts'
import { dynamoReports } from './dynamo.ts'
import { createWatches } from './watch.ts'
import { watchStore } from './watch-store.ts'
import { createPush } from './push.ts'

type HttpApiEvent = {
  rawPath:string
  rawQueryString:string
  requestContext:{http:{method:string}}
  headers?:Record<string,string>
  body?:string
  isBase64Encoded?:boolean
}

export function createHandler(dispatch:ReturnType<typeof createDispatch>) {
  return (event:HttpApiEvent)=>dispatch({
    method:event.requestContext.http.method,
    path:event.rawPath+'?'+event.rawQueryString,
    headers:event.headers ?? {},
    body:async ()=>Buffer.from(event.body ?? '',event.isBase64Encoded ? 'base64' : 'utf8')
  })
}

// Reuse the SDK client and station cache across warm invocations.
function setup() {
  const table = process.env.FOG_REPORTS_TABLE
  const journeys = process.env.FOG_WATCH_TABLE
  if (!table || !journeys) throw new Error('Missing Lambda table configuration')
  const reports = dynamoReports(table)
  const watches = createWatches(watchStore(journeys),reports,undefined,createPush(process.env.FOG_PUSH_PARAMETER))
  return {tick:watches.tick,http:createHandler(createDispatch(reports,undefined,watches))}
}
let active:ReturnType<typeof setup> | undefined
export function handler(event:HttpApiEvent | {task:'check-watches'}) {
  active ??= setup()
  if ('task' in event && event.task==='check-watches') return active.tick()
  if ('requestContext' in event) return active.http(event)
  throw new Error('Unsupported event')
}
