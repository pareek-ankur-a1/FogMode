import { createDispatch } from './dispatch.ts'
import { dynamoReports } from './dynamo.ts'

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
let active:ReturnType<typeof createHandler> | undefined
export function handler(event:HttpApiEvent) {
  const table = process.env.FOG_REPORTS_TABLE
  if (!table) throw new Error('FOG_REPORTS_TABLE is required for Lambda')
  active ??= createHandler(createDispatch(dynamoReports(table)))
  return active(event)
}
