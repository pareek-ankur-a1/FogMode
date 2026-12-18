import test from 'node:test'
import assert from 'node:assert/strict'
import { createReports } from '../server/community.ts'
import { simulate, initial } from '../src/simulation.ts'

const now = Date.parse('2026-12-18T15:00:00Z')
const report = {trainId:'2026-12-18#123',session:crypto.randomUUID(),at:now,delay:480000,anchor:now-480000}
const query = new URLSearchParams({trainId:report.trainId,scheduled:String(now+600000)})

test('only timing fields are accepted and aggregate responses omit session and anchor',()=>{
  const store = createReports()
  assert.equal(store.submit({...report,latitude:60},now),400)
  assert.equal(store.submit({...report,at:now+1},now),400)
  assert.equal(store.submit({...report,anchor:now+600000},now),400)
  assert.equal(store.submit(report,now),204)
  assert.deepEqual(store.read(query,now),{observedAt:now,delay:480000,confidence:'low',contributors:1})
})

test('sessions do not double count, can withdraw, and automatically expire',()=>{
  const store = createReports()
  store.submit(report,now)
  assert.equal(store.submit(report,now),409)
  store.submit({...report,session:crypto.randomUUID()},now)
  assert.equal(store.read(query,now)?.confidence,'moderate')
  store.submit({session:report.session},now)
  assert.equal(store.read(query,now)?.contributors,1)
  assert.equal(store.read(query,now+120001),null)
})

test('different dates, upstream stops and conflicting sessions are isolated',()=>{
  const store = createReports()
  store.submit(report,now)
  const other = new URLSearchParams(query)
  other.set('trainId','2026-12-19#123')
  assert.equal(store.read(other,now),null)
  other.set('trainId',report.trainId)
  other.set('scheduled',String(report.anchor))
  assert.equal(store.read(other,now),null)
  store.submit({...report,session:crypto.randomUUID(),delay:360000},now)
  assert.equal(store.read(query,now),null)
})

test('simulation progresses from outage to community data to official recovery',()=>{
  const outage = {...initial,feed:'Stale'}
  assert.equal(simulate(outage).state,'Uncertain')
  const one = simulate({...outage,riders:1})
  assert.equal(one.inbound.community?.confidence,'low')
  assert.equal(one.margin,-6)
  const three = simulate({...outage,riders:3})
  assert.equal(three.inbound.community?.contributors,3)
  assert.equal(three.margin,-4)
  assert.equal(simulate({...initial,riders:3}).community,false)
})

test('outbound reports never produce an all-clear or override cancellation',()=>{
  const settings = {...initial,feed:'Outgoing',riders:3}
  const result = simulate(settings)
  assert.equal(result.outbound.community?.confidence,'moderate')
  assert.equal(result.state,'Tight')
  assert.equal(result.margin,7)
  assert.equal(simulate({...settings,cancelled:true}).state,'Cancelled')
})
