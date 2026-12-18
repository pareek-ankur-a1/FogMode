import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createHandler } from '../server/lambda.ts'
import { createDispatch } from '../server/dispatch.ts'
import { createReports } from '../server/community.ts'
import { handleApi } from '../server/http.ts'

const get = {requestContext:{http:{method:'GET'}},rawPath:'/api/community',rawQueryString:''}
const post = {...get,requestContext:{http:{method:'POST'}},headers:{'content-type':'application/json'}}

test('API Gateway v2 decodes base64 submissions and preserves encoded train IDs',async ()=>{
  const invoke = createHandler(createDispatch(createReports()))
  const now = Date.now()
  const row = {session:crypto.randomUUID(),trainId:'2026-12-18#160',anchor:now,at:now,delay:0}
  const body = Buffer.from(JSON.stringify(row)).toString('base64')
  assert.equal((await invoke({...post,body,isBase64Encoded:true})).statusCode,204)
  const response = await invoke({...get,rawQueryString:'trainId=2026-12-18%23160&scheduled='+(now+60000)})
  assert.equal(response.headers['Cache-Control'],'no-store')
  assert.deepEqual(JSON.parse(response.body).data,{contributors:1,confidence:'low',delay:0,observedAt:now})
  assert.equal((await invoke({...get,rawPath:'/api/trains',rawQueryString:'from=TPE&to=TPE'})).statusCode,400)
})

test('local HTTP and Lambda enforce the same report safeguards',async t=>{
  const server = createServer(handleApi).listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.close()})
  const address = server.address()
  assert.ok(address && typeof address==='object')
  const invoke = createHandler(createDispatch(createReports()))
  for(const [body,site,status] of [['{','same-origin',400],['é'.repeat(257),'same-origin',413],['{}','cross-site',403]] as const){
    const headers = {...post.headers,'sec-fetch-site':site}
    assert.equal((await invoke({...post,body,headers})).statusCode,status)
    const response:Response = await fetch('http://127.0.0.1:'+address.port+post.rawPath,{method:'POST',body,headers})
    assert.equal(response.status,status)
  }
})
