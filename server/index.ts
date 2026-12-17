import { createServer } from 'node:http'
import { createApi } from './api.ts'

const api = createApi()
const origin = 'http://127.0.0.1:3001'

createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'GET') {
    res.writeHead(405, { Allow: 'GET' }).end(JSON.stringify({ error: 'GET only' }))
    return
  }
  try {
    const { status, body } = await api(new URL(req.url ?? '/', origin))
    res.writeHead(status).end(JSON.stringify(body))
  } catch {
    res.writeHead(400).end(JSON.stringify({ error: 'Invalid request' }))
  }
}).listen(3001, '127.0.0.1', () => console.log('Fog Mode API at ' + origin))
