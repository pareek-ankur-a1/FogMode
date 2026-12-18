import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { Server } from 'node:http'
import { CreateTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, GetCommand } from '@aws-sdk/lib-dynamodb'
import { dynamoReports } from '../server/dynamo.ts'

test('two API instances share reports and ignore expired rows before TTL cleanup',async t=>{
  const emulator:Server = createRequire(import.meta.url)('dynalite')({createTableMs:0})
  emulator.listen(0,'127.0.0.1')
  await once(emulator,'listening')
  t.after(()=>{ emulator.close() })
  const address = emulator.address()
  assert.ok(address && typeof address==='object')
  const client = new DynamoDBClient({
    endpoint:'http://127.0.0.1:'+address.port, region:'ap-southeast-2',
    credentials:{accessKeyId:'offline',secretAccessKey:'offline'}
  })
  t.after(()=>client.destroy())
  const template = JSON.parse(readFileSync(new URL('../infra/reports.json',import.meta.url),'utf8'))
  const {TimeToLiveSpecification,...schema} = template.Resources.Reports.Properties
  const TableName = 'Reports'
  await client.send(new CreateTableCommand({TableName,...schema}))
  const db = DynamoDBDocumentClient.from(client)
  const a = dynamoReports(TableName,db)
  const b = dynamoReports(TableName,db)
  const now = Date.now()
  const row = {trainId:'2026-12-18#160',session:crypto.randomUUID(),at:now,anchor:now-60000,delay:60000}
  const params = new URLSearchParams({trainId:row.trainId,scheduled:String(now+600000)})
  assert.equal(await a.submit({...row,latitude:60},now),400)
  assert.deepEqual((await Promise.all([a.submit(row,now),b.submit(row,now)])).sort(),[204,409])
  assert.equal(await b.submit({...row,trainId:'2026-12-19#160',anchor:now,at:now+1},now+1),409)
  assert.equal(await b.submit({...row,at:now+1},now+1),409)
  assert.equal(await b.submit({...row,at:now+1,anchor:row.anchor+1},now+1),204)
  assert.equal(await a.submit(row,now+1),409)
  assert.deepEqual(await a.read(params,now+1),{
    contributors:1,confidence:'low',delay:60000,observedAt:now+1
  })
  const upstream = new URLSearchParams(params)
  upstream.set('scheduled',String(row.anchor))
  assert.equal(await a.read(upstream,now+1),null)
  const other = { ...row,session:crypto.randomUUID() }
  assert.equal(await a.submit(other,now+1),204)
  assert.equal((await b.read(params,now+1))?.confidence,'moderate')
  assert.equal(await b.submit({session:other.session},now+1),204)
  assert.equal((await a.read(params,now+1))?.contributors,1)
  assert.equal(await b.read(params,now+120002),null)
  const stored = await db.send(new GetCommand({TableName,Key:{session:row.session}}))
  assert.equal(stored.Item?.[TimeToLiveSpecification.AttributeName],Math.floor((now+120001)/1000)+1)
})
