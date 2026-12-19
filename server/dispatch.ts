import { ZodError } from 'zod'
import type { createWatches } from './watch.ts'
import { createApi } from './api.ts'
import type { createReports } from './community.ts'
import type { dynamoReports } from './dynamo.ts'

type Request = {
  path:string
  method:string
  headers:Record<string,string|string[]|undefined>
  body:()=>Promise<Buffer>
}

export const maxBody = 3072

function reply(statusCode:number, data?:unknown, headers:Record<string,string> = {}) {
  return {
    statusCode,
    headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers},
    body:data === undefined ? '' : JSON.stringify(data)
  }
}

export function createDispatch(reports:ReturnType<typeof createReports | typeof dynamoReports>, api=createApi(),
  watches?:ReturnType<typeof createWatches>) {
  return async ({path,method,headers,body}:Request)=>{
    try {
      const url = new URL('http://localhost'+path)
      const watch = url.pathname === '/api/watch'
      if (watch && method !== 'POST') return reply(405,undefined,{Allow:'POST'})
      if (!watch && url.pathname !== '/api/community') {
        if (method !== 'GET') return reply(405,{error:'GET only'},{Allow:'GET'})
        const result = await api(url)
        return reply(result.status,result.body)
      }
      if (method === 'GET')
        return reply(200,{data:await reports.read(url.searchParams,Date.now())})
      if (method !== 'POST') return reply(405,undefined,{Allow:'GET, POST'})
      const site = headers['sec-fetch-site']
      if (headers['content-type'] !== 'application/json' || (site && site !== 'same-origin'))
        return reply(403)
      const bytes = await body()
      if (bytes.length > (watch ? maxBody : 512)) return reply(413)
      const input = JSON.parse(bytes.toString('utf8'))
      if (watch) {
        if (!watches) return reply(503)
        const result = await watches.handle(input)
        return reply(result.status,'data' in result ? result.data : undefined)
      }
      return reply(await reports.submit(input,Date.now()))
    } catch (error) {
      if (error instanceof ZodError || error instanceof SyntaxError)
        return reply(400,{error:'Invalid request'})
      return reply(503,{error:'Service temporarily unavailable'})
    }
  }
}
