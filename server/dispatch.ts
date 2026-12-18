import { ZodError } from 'zod'
import { createApi } from './api.ts'
import type { createReports } from './community.ts'
import type { dynamoReports } from './dynamo.ts'

type Request = {
  path:string
  method:string
  headers:Record<string,string|string[]|undefined>
  body:()=>Promise<Buffer>
}

export const maxBody = 512

function reply(statusCode:number, data?:unknown, headers:Record<string,string> = {}) {
  return {
    statusCode,
    headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers},
    body:data === undefined ? '' : JSON.stringify(data)
  }
}

export function createDispatch(reports:ReturnType<typeof createReports | typeof dynamoReports>, api=createApi()) {
  return async ({path,method,headers,body}:Request)=>{
    try {
      const url = new URL('http://localhost'+path)
      if (url.pathname !== '/api/community') {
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
      if (bytes.length > maxBody) return reply(413)
      return reply(await reports.submit(JSON.parse(bytes.toString('utf8')),Date.now()))
    } catch (error) {
      if (error instanceof ZodError || error instanceof SyntaxError)
        return reply(400,{error:'Invalid request'})
      return reply(503,{error:'Service temporarily unavailable'})
    }
  }
}
