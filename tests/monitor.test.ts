import { test } from 'node:test'
import assert from 'node:assert/strict'
import { advance, pollInterval, type Observation } from '../src/monitor.ts'

const minute = 60000
const healthy:Observation = {
  journey:'A/B', now:0, checkedAt:0, deadline:40*minute, expiresAt:110*minute,
  state:'On track', margin:5, projected:false, fresh:true, tracks:'2 → 5', backup:'I at 18:22'
}
const tight:Observation = {...healthy,state:'Tight',margin:1}
const risk:Observation = {...healthy,state:'At risk',margin:-2}
const outage:Observation = {...healthy,state:'Uncertain',fresh:false,margin:null,backup:null}
const check = (event:Observation,n:number) => ({...event,now:n*minute,checkedAt:n*minute})

test('check comfortable distant transfers less often and speed up on risk or proximity',()=>{
  assert.equal(pollInterval(healthy),2*minute)
  assert.equal(pollInterval(check(healthy,10)),minute)
  assert.equal(pollInterval(outage),minute)
  assert.equal(pollInterval(tight),minute)
})

test('tight needs two checks, not clock ticks, rapid retries or interrupted observations',()=>{
  let m = advance(undefined,tight)
  m = advance(m,{...tight,now:minute})
  m = advance(m,check(tight,0.5))
  assert.equal(m.history.length,0)
  m = advance(m,check(healthy,1))
  m = advance(m,check(tight,2))
  assert.equal(m.history.length,0)
  m = advance(m,check(tight,3))
  assert.equal(m.history[0].title,'Tight connection')
  assert.equal(advance(m,check(tight,4)).history.length,1)
})

test('urgent tight warning escalates once with an actionable backup',()=>{
  let m = advance(undefined,check(tight,30))
  assert.equal(m.level,1)
  m = advance(m,check(risk,31))
  assert.equal(m.history.length,2)
  assert.match(m.history[0].detail,/2 min short.*18:22/)
  assert.equal(advance(m,check(risk,32)).history.length,2)
})

test('an outage becomes urgent as the deadline approaches even without new data',()=>{
  let m = advance(undefined,outage)
  assert.equal(m.history.length,0)
  m = advance(m,{...outage,now:30*minute})
  assert.equal(m.history[0].title,'Timing uncertain')
  assert.equal(advance(m,check(outage,31)).history.length,1)
  assert.equal(advance(m,check(risk,32)).level,2)
})

test('recovery requires two fresh checks with five minutes spare, then risk can re-arm',()=>{
  let m = advance(undefined,risk)
  m = advance(m,check(healthy,1))
  m = advance(m,{...check(healthy,2),margin:4})
  m = advance(m,{...check(healthy,3),fresh:false,projected:true})
  m = advance(m,check(healthy,4))
  assert.equal(m.history.length,1)
  m = advance(m,check(healthy,5))
  assert.equal(m.history[0].title,'Connection recovered')
  assert.equal(advance(m,check(risk,6)).history.length,3)
})

test('changed tracks and a replaced backup produce one combined update',()=>{
  const event = {...risk,tracks:'2 → 3',backup:'I at 18:32'}
  const m = advance(advance(undefined,risk),event)
  assert.match(m.history[0].detail,/18:32.*2 → 3/)
  assert.equal(advance(m,event).history.length,2)
})

test('departures and cancellations end checks only for that connection',()=>{
  for(const state of ['Departed','Cancelled','Journey disrupted'] as const) {
    const m = advance(undefined,{...risk,state})
    assert.equal(m.stopped,state)
    assert.equal(advance(m,risk),m)
    const other = advance(m,{...healthy,journey:'A/C'})
    assert.equal(other.stopped,undefined)
    assert.deepEqual(other.history,[])
  }
})

test('stop after a prolonged outage without claiming a missed connection',()=>{
  const m = advance(undefined,check(outage,110))
  assert.equal(m.stopped,'Monitoring expired')
  assert.match(m.history[0].detail,/unconfirmed/)
})
