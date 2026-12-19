import type { RequestListener } from 'node:http'
import { createReports } from './community.ts'
import { dynamoReports } from './dynamo.ts'
import { createDispatch, maxBody } from './dispatch.ts'
import { createWatches, memoryStore } from './watch.ts'

function reportStore() {
  const table = process.env.FOG_REPORTS_TABLE
  if (table) return dynamoReports(table)
  const local = createReports()
  setInterval(()=>local.expire(Date.now()),15000).unref()
  return local
}
const reports = reportStore()
const watches = createWatches(memoryStore(),reports)
setInterval(()=>void watches.tick().catch(()=>console.error('Local watch check failed')),60000).unref()
const dispatch = createDispatch(reports,undefined,watches)

export const handleApi:RequestListener = async (req,res)=>{
  const response = await dispatch({
    path:req.url ?? '/',method:req.method ?? '',headers:req.headers,
    body:async ()=>{
      const chunks:Buffer[] = []
      let length = 0
      for await (const chunk of req.iterator({destroyOnReturn:false})) {
        length += chunk.length
        if (length > maxBody) {
          req.resume()
          return Buffer.alloc(maxBody+1)
        }
        chunks.push(chunk)
      }
      return Buffer.concat(chunks)
    }
  })
  res.writeHead(response.statusCode,response.headers).end(response.body)
}
