import assert from 'node:assert/strict'
import test from 'node:test'
import { createApi } from '../server/api.ts'
import { route } from '../server/railway.ts'

const url = (path: string) => new URL('http://localhost/api/' + path)
const query = url('trains?from=tkl&to=LEN&date=2026-12-17')
const departure = {
  type: 'DEPARTURE', stationShortCode: 'TKL', scheduledTime: '2026-12-17T23:59:00Z',
  commercialStop: true, cancelled: false
}
const arrival = {
  ...departure, type: 'ARRIVAL', stationShortCode: 'LEN', scheduledTime: '2026-12-18T00:07:00Z'
}
const train = {
  departureDate: '2026-12-17', trainNumber: 123, version: 42, trainType: 'HL',
  commuterLineID: 'I', trainCategory: 'Commuter', cancelled: false, timeTableRows: [departure, arrival]
}

test('ignore pass-throughs, wrong directions and freight', () => {
  const data = [
    {...train, timeTableRows: [arrival, departure]},
    {...train, timeTableRows: [departure, {...arrival, commercialStop:false}]},
    {...train, trainCategory:'Freight'}
  ]
  assert.deepEqual(route(data, 'TKL', 'LEN'), [])
})

test('preserve cancellation, actual time, unknown delay and missing track', () => {
  const first = {...departure, actualTime: departure.scheduledTime, commercialTrack: '5'}
  const last = {...arrival, unknownDelay:true, liveEstimateTime:arrival.scheduledTime, cancelled:true}
  const [leg] = route([{...train, timeTableRows:[first,last]}], 'TKL','LEN')
  assert.equal(leg.id, '2026-12-17#123')
  assert.equal(leg.cancelled, true)
  assert.equal(leg.departure.actual, Date.parse(first.actualTime))
  assert.equal(leg.departure.plannedTrack, '5')
  assert.equal(leg.arrival.estimated, null)
  assert.equal(leg.arrival.unknownDelay, true)
  assert.equal(leg.arrival.plannedTrack, null)
})

test('validate dates and station codes before requesting data', async () => {
  const api = createApi(async () => { throw Error('Unexpected call') })
  for (const input of ['from=A&to=A&date=2026-12-17','from=A&to=B&date=2026-02-30','from=../&to=B&date=2026-12-17'])
    assert.equal((await api(url('trains?' + input))).status, 400)
})

test('concurrent route searches share one fetch and later requests refresh', async () => {
  const calls: string[] = []
  const api = createApi(async path => {
    calls.push(String(path))
    return Response.json([train])
  })
  const [a,b] = await Promise.all([api(query), api(query)])
  assert.equal(a.status, 200)
  assert.deepEqual(a,b)
  assert.deepEqual(calls, ['https://rata.digitraffic.fi/api/v1/live-trains/station/TKL/LEN?departure_date=2026-12-17'])
  await api(query)
  assert.equal(calls.length, 2)
})

test('cache only passenger stations, including Finnish letters', async () => {
  let calls = 0
  const api = createApi(async () => {
    calls++
    const station = { stationShortCode:'KÄP', stationName:'Käpylä', passengerTraffic:true,
      latitude:60.22, longitude:24.94 }
    return Response.json([station,{...station, passengerTraffic:false}])
  })
  await api(url('stations'))
  const {body} = await api(url('stations'))
  assert.ok('data' in body)
  assert.deepEqual(body.data,[{code:'KÄP',name:'Käpylä',latitude:60.22,longitude:24.94}])
  assert.equal(calls,1)
})

test('single service must match both date and train number', async () => {
  const api = createApi(async () => Response.json([train]))
  assert.equal((await api(url('trains/2026-12-17/123'))).status,200)
  assert.equal((await api(url('trains/2026-12-18/123'))).status,404)
})

test('distinguish empty results from malformed responses, throttling and timeouts', async () => {
  assert.equal((await createApi(async () => Response.json([]))(query)).status,200)
  assert.equal((await createApi(async () => Response.json([{}]))(query)).status,502)
  assert.equal((await createApi(async () => new Response(null,{status:429}))(query)).status,503)
  const timeout = createApi(async () => { throw new DOMException('Timeout','TimeoutError') })
  assert.equal((await timeout(query)).status,504)
})
