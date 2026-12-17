import { createServer } from 'node:http'
import { handleApi } from './http.ts'

createServer(handleApi).listen(3001, '127.0.0.1', () => console.log('Fog Mode API at http://127.0.0.1:3001'))
