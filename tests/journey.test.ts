import assert from 'node:assert/strict'
import test from 'node:test'
import { localDate, nextDay, resolve, selectable, time, transfer } from '../src/journey.ts'
import { route } from '../server/railway.ts'

const stop = { commercialStop:true, cancelled:false }
const [leg] = route([{
  departureDate:'2026-12-17', trainNumber:12, trainType:'IC', trainCategory:'Long-distance',
  version:1, cancelled:false, timeTableRows:[
    {...stop, stationShortCode:'TPE', type:'DEPARTURE', scheduledTime:'2026-12-17T21:50:00Z'},
    {...stop, stationShortCode:'TKL', type:'ARRIVAL', scheduledTime:'2026-12-17T22:40:00Z'}
  ]
}], 'TPE','TKL')
const now = leg.departure.scheduled + 60000

test('show exact transfer gaps and overnight waits', () => {
  const gap = (seconds:number) => transfer(leg, {...leg, departure:{
    ...leg.departure, scheduled:leg.arrival.scheduled + seconds * 1000
  }})
  assert.equal(gap(90),'1 min 30 s')
  assert.equal(gap(1101 * 60),'18 h 21 min')
  assert.equal(time(now + 30000),'23:51:30')
})

test('resolve station names and codes without accepting partial names', () => {
  const list = [{code:'TPE',name:'Tampere asema'}]
  assert.equal(resolve(list,' tampere '),list[0])
  assert.equal(resolve(list,'tpe'),list[0])
  assert.equal(resolve(list,'Tam'),undefined)
})
test('connection day uses Helsinki local arrival and calendar rollover', () => {
  assert.equal(localDate(leg.arrival.scheduled),'2026-12-18')
  assert.equal(nextDay('2026-12-31'),'2027-01-01')
})
test('allow passengers already riding, exclude completed or cancelled legs', () => {
  assert.ok(selectable({...leg,departure:{...leg.departure,actual:now}},now))
  assert.ok(!selectable({...leg,cancelled:true},now))
  assert.ok(!selectable(leg,leg.arrival.scheduled))
})
test('connecting train must be distinct, later, and still at the station or upcoming', () => {
  const departure = {...leg.departure, scheduled:leg.arrival.scheduled + 60000}
  const later = {...leg, id:'other',departure}
  assert.ok(selectable(later,now,leg))
  assert.ok(!selectable({...leg,departure},now,leg))
  assert.ok(!selectable({...leg,id:'other'},now,leg))
  assert.ok(!selectable({...later,departure:{...departure,actual:now}},now,leg))
})
