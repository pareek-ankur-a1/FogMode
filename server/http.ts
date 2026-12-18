import type { RequestListener } from 'node:http'
import { createApi } from './api.ts'
import { createReports } from './community.ts'

const api = createApi()
const reports = createReports()
setInterval(()=>reports.expire(Date.now()),15000).unref()
const origin = 'http://127.0.0.1:3001'

export const handleApi: RequestListener = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  try {
    const url = new URL(req.url ?? '/', origin)
    if (url.pathname === '/api/community') {
      if (req.method === 'GET') {
        res.end(JSON.stringify({data:reports.read(url.searchParams,Date.now())}))
        return
      }
      if (req.method === 'POST') {
        if (req.headers['content-type'] !== 'application/json' ||
          (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
          res.writeHead(403).end()
          return
        }
        let text = ''
        for await (const chunk of req) {
          text += chunk
          if (text.length>512) { res.writeHead(413).end(); return }
        }
        res.writeHead(reports.submit(JSON.parse(text),Date.now())).end()
        return
      }
      res.writeHead(405,{Allow:'GET, POST'}).end()
      return
    }
    if (req.method !== 'GET') {
      res.writeHead(405, { Allow: 'GET' }).end(JSON.stringify({ error: 'GET only' }))
      return
    }
    const { status, body } = await api(url)
    res.writeHead(status).end(JSON.stringify(body))
  } catch {
    res.writeHead(400).end(JSON.stringify({ error: 'Invalid request' }))
  }
}
