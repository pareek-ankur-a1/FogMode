import test from 'node:test'
import assert from 'node:assert/strict'
import { assess, type Journey } from '../src/connection.ts'

const minute = 60_000
const start = Date.parse('2026-12-17T23:55:00Z')
const train = (minutes: number, walkMinutes = 5) => ({
  scheduled: start + minutes * minute, id: String(minutes), track: '5', walkMinutes
})
const base: Journey = {
  now: start, updatedAt: start, arrival: start + 5 * minute, extraMinutes: 0,
  connection: train(17), alternatives: [train(37), train(27)]
}

test('overnight transfer includes boarding and walking', () => {
  assert.equal(assess(base).main.margin, 6)
  assert.equal(assess(base).state, 'On track')
})
test('three minutes spare is comfortable, zero is tight, negative is at risk', () => {
  for (const [extraMinutes, expected] of [[3,'On track'],[6,'Tight'],[7,'At risk']] as const)
    assert.equal(assess({...base, extraMinutes}).state, expected)
})
test('relying on an outbound delay stays tight', () => {
  const connection = {...train(17), estimated: start + 25 * minute}
  assert.equal(assess({...base, connection, extraMinutes: 7}).state, 'Tight')
})
test('stale or absent arrivals cannot promise a reachable backup', () => {
  for (const update of [{updatedAt: start - 4 * minute}, {arrival: undefined}]) {
    const result = assess({...base, ...update})
    assert.equal(result.state, 'Uncertain')
    assert.equal(result.backup, undefined)
    assert.equal(result.nextScheduled.id, '27')
  }
})
test('confirmed arrival overrides old forecasts', () => {
  assert.equal(assess({...base, actualArrival: start, updatedAt: undefined}).state, 'On track')
})
test('skip cancelled, departed and distant transfers in favour of a comfortable backup', () => {
  const alternatives = [train(27), {...train(20),cancelled:true}, {...train(21),departed:true}, train(22,16)]
  assert.equal(assess({...base, alternatives}).backup?.id, '27')
})
test('cancellation overrides uncertainty and no service is handled', () => {
  const result = assess({...base, arrival: undefined, connection: {...train(17),cancelled:true}, alternatives: []})
  assert.equal(result.state, 'Cancelled')
  assert.equal(result.nextScheduled, undefined)
})
