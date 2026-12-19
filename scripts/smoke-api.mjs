import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'

const base = process.argv[2]?.replace(/\/$/, '')
assert.ok(base && /^https:\/\/[a-z0-9]+\.execute-api\.ap-southeast-2\.amazonaws\.com\/api$/.test(base),
  'Pass the Sydney stack ApiUrl as the first argument')

async function request(path, expected = 200, payload) {
  const response = await fetch(base + path, {
    signal: AbortSignal.timeout(20000),
    redirect: 'error',
    ...(payload && {
      method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify(payload)
    })
  })
  assert.equal(response.status, expected, path + ' returned HTTP ' + response.status)
  if (expected === 200) return (await response.json()).data
}

async function railway() {
  const stations = await request('/stations')
  for (const code of ['TPE','TKL','LEN']) assert.ok(stations.some(s => s.code === code), code)
  const date = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Helsinki'}).format(new Date())
  console.log(stations.length, 'stations. Checking Helsinki date', date)
  for (const [from,to] of [['TPE','TKL'],['TKL','LEN']]) {
    const services = await request('/trains?' + new URLSearchParams({from,to,date}))
    const leg = services.find(t => !t.cancelled)
    assert.ok(leg, 'No running services for ' + from + ' to ' + to)
    assert.equal(leg.departure.station, from)
    assert.equal(leg.arrival.station, to)
    const train = await request('/trains/' + leg.date + '/' + leg.number)
    assert.equal(train.id, leg.id)
    assert.ok(train.stops.some(stop => stop.station === to))
    console.log(from, to, services.length, 'services. Verified', train.id)
  }
  await request('/trains?from=TPE&to=TPE&date=' + date, 400)
}

async function community() {
  const session = crypto.randomUUID()
  const at = Date.now() - 5000
  // Isolate this short-lived observation from every real journey.
  const trainId = '2099-12-31#' + (10000 + Math.floor(Math.random()*90000))
  const row = {session, trainId, at, delay:60000, anchor:at-60000}
  const path = '/community?' + new URLSearchParams({trainId,scheduled:String(at+600000)})
  async function check(expected) {
    // The secondary index can lag behind a successful write or withdrawal.
    for (let i=0; i<8; i++) {
      const data = await request(path)
      if (i===7 || (data===null)===(expected===null)) return assert.deepEqual(data,expected)
      await sleep(500)
    }
  }
  await check(null)
  try {
    await request('/community',204,row)
    await request('/community',409,row)
    await check({delay:60000,observedAt:at,contributors:1,confidence:'low'})
  } finally {
    await request('/community',204,{session})
  }
  await check(null)
  console.log('Community write, duplicate rejection, aggregate and withdrawal verified')
}

for (const check of [railway,community]) {
  try { await check() }
  catch (error) { console.error(check.name, error); process.exitCode = 1 }
}
