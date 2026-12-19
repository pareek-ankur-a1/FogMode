import test from 'node:test'
import assert from 'node:assert/strict'
import { createApi } from '../server/api.ts'
import { createReports } from '../server/community.ts'
import { createWatches, memoryStore } from '../server/watch.ts'
import { createPush, type Push, type Message } from '../server/push.ts'
import * as webpush from 'web-push'
import { randomBytes } from 'node:crypto'

const date = '2026-12-19'
const now = Date.parse(date+'T12:00:00Z')
const key = {slot:3,token:crypto.randomUUID()}
const start = {...key,action:'start',preference:5,from:'TPE',via:'TKL',to:'LEN',
  first:{date,id:date+'#1'},second:{date,id:date+'#2'}}
function fixture(push?:Push) {
  const store = memoryStore()
  const flags = {down:false,cancelled:false,calls:0}
  const api = createApi(async path=>{
    flags.calls++
    const first = String(path).includes('/TPE/')
    if (first && flags.down) return new Response(null,{status:503})
    const stop = (stationShortCode:string,type:string,offset:number)=>({
      stationShortCode,type,scheduledTime:new Date(now+offset*60000).toISOString(),
      cancelled:false,commercialStop:true
    })
    return Response.json([{departureDate:date,trainNumber:first?1:2,trainType:'IC',version:1,
      trainCategory:'Long-distance',cancelled:!first && flags.cancelled,
      timeTableRows:first?[stop('TPE','DEPARTURE',-5),stop('TKL','ARRIVAL',10)]:
        [stop('TKL','DEPARTURE',14),stop('LEN','ARRIVAL',40)]}])
  })
  return {store,flags,...createWatches(store,createReports(),api,push)}
}

const subscription = {endpoint:'https://fcm.googleapis.com/fcm/send/test',
  keys:{p256dh:webpush.generateVAPIDKeys().publicKey,auth:randomBytes(16).toString('base64url')}}
const enable = {...key,action:'subscribe',subscription}

test('only an owner can enable push, and a new notice sends once across racing checks',async t=>{
  t.mock.timers.enable({apis:['Date'],now})
  const sent:Message[]=[]
  const {handle,flags,tick,store} = fixture({publicKey:async()=>'public',
    async send(_,notice){sent.push(notice);return 'accepted'}})
  await handle(start)
  assert.equal((await handle({...enable,token:crypto.randomUUID()})).status,404)
  assert.equal(sent.length,0)
  const response = await handle(enable)
  assert.equal(response.status,200)
  assert.ok(!JSON.stringify(response).includes(subscription.endpoint))
  assert.equal((await handle(enable)).status,429)
  flags.down=true
  t.mock.timers.tick(60000)
  await Promise.all([tick(),tick()])
  t.mock.timers.tick(60000)
  await tick()
  assert.deepEqual(sent.map(m=>m.title),['Fog Mode alerts enabled','Timing uncertain'])
  await handle({...key,action:'unsubscribe'})
  flags.cancelled=true
  t.mock.timers.tick(60000)
  await tick()
  assert.equal(sent.length,2)
  assert.equal((await store.get(key.slot))?.monitor.stopped,'Cancelled')
})

test('expired push targets are removed without losing alert history',async t=>{
  t.mock.timers.enable({apis:['Date'],now})
  const {handle,store,flags,tick} = fixture({publicKey:async()=>'public',send:async()=>'expired'})
  await handle(start)
  await handle(enable)
  assert.equal((await store.get(3))?.subscription,undefined)
  flags.down=true
  t.mock.timers.tick(60000)
  await tick()
  assert.equal((await store.get(3))?.monitor.history.length,2)
})

test('push endpoint validation rejects arbitrary hosts, unexpected fields and malformed keys',async t=>{
  t.mock.timers.enable({apis:['Date'],now})
  const {handle} = fixture()
  for(const endpoint of ['https://example.com/test','http://fcm.googleapis.com/fcm/send/test',
    'https://fcm.googleapis.com.example.org/fcm/send/test','https://fcm.googleapis.com:8844/fcm/send/test'])
    await assert.rejects(handle({...enable,subscription:{...subscription,endpoint}}))
  await assert.rejects(handle({...enable,title:'custom'}))
  await assert.rejects(handle({...enable,subscription:{...subscription,keys:{}}}))
})

test('Web Push library builds an encrypted request, refuses redirects and handles provider errors',async t=>{
  const push = createPush()
  const payload = {title:'Timing uncertain',body:'Check station boards'}
  let code=201
  const mock=t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:code}))
  assert.equal(await push.send(subscription,payload),'accepted')
  const options = mock.mock.calls[0].arguments[1]
  assert.ok(options?.body instanceof Uint8Array)
  assert.equal(options.redirect,'error')
  assert.ok(!Buffer.from(options.body).includes(payload.title))
  assert.equal(new Headers(options.headers).get('content-encoding'),'aes128gcm')
  code=410
  assert.equal(await push.send(subscription,payload),'expired')
  code=503
  assert.equal(await push.send(subscription,payload),'failed')
})

test('a background run shares fetches, records outages and stops on cancellation',async t=>{
  t.mock.timers.enable({apis:['Date'],now})
  const {handle,store,flags,tick} = fixture()
  assert.equal((await handle(start)).status,200)
  assert.equal((await store.get(3))?.monitor.history[0].title,'Connection at risk')
  assert.equal((await handle({...start,slot:4,token:crypto.randomUUID()})).status,200)
  assert.equal(await tick(),0)
  flags.down=true
  t.mock.timers.tick(60000)
  assert.equal(await tick(),2)
  assert.equal(flags.calls,6)
  const row = await store.get(3)
  assert.equal(row?.state,'Uncertain')
  assert.equal(row?.monitor.history[0].title,'Timing uncertain')
  flags.cancelled=true
  t.mock.timers.tick(60000)
  await tick()
  assert.equal((await store.get(3))?.monitor.stopped,'Cancelled')
  t.mock.timers.tick(60000)
  assert.equal(await tick(),0)
  t.mock.timers.tick(3600001)
  assert.equal((await handle({...key,action:'read'})).status,404)
})

test('watch ownership, retries and late checks cannot overwrite another journey',async t=>{
  t.mock.timers.enable({apis:['Date'],now})
  const {handle,store} = fixture()
  assert.equal((await handle(start)).status,200)
  assert.equal((await handle(start)).status,200)
  const old = (await store.get(3))!
  const stranger = {...key,token:crypto.randomUUID()}
  assert.equal((await handle({...stranger,action:'read'})).status,404)
  assert.equal((await handle({...start,...stranger})).status,409)
  await handle({...stranger,action:'stop'})
  assert.equal((await handle({...key,action:'read'})).status,200)
  await handle({...key,action:'stop'})
  assert.equal(await store.save(old,old),false)
  assert.equal((await handle({...key,action:'read'})).status,404)
})

test('reject invalid trips, untrusted fields and unavailable timetables',async t=>{
  t.mock.timers.enable({apis:['Date'],now})
  const {handle,flags} = fixture()
  await assert.rejects(handle({...start,latitude:10}))
  await assert.rejects(handle({...start,slot:16}))
  assert.equal((await handle({...start,via:'TPE'})).status,400)
  assert.equal((await handle({...start,second:{date,id:date+'#8'}})).status,422)
  flags.down=true
  assert.equal((await handle(start)).status,503)
})
