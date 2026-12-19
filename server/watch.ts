import { z } from 'zod'
import { createApi } from './api.ts'
import { evaluateSelection, updateSelection, type Selection } from '../src/assessment.ts'
import { advance, observation, type Monitor } from '../src/monitor.ts'
import { selectable, type Leg } from '../src/journey.ts'
import type { createReports } from './community.ts'
import type { dynamoReports } from './dynamo.ts'
import { createPush, subscription, type Push, type Message } from './push.ts'

const minute = 60000
const hour = 60*minute
export const capacity = 16
const station = z.string().regex(/^[A-ZÄÖÅ0-9]{1,8}$/u)
const leg = z.strictObject({id:z.string().regex(/^\d{4}-\d{2}-\d{2}#[1-9]\d{0,4}$/),date:z.iso.date()})
const key = z.strictObject({slot:z.int().min(0).max(capacity-1),token:z.uuid()})
const command = z.discriminatedUnion('action',[
  key.extend({action:z.literal('read')}),
  key.extend({action:z.literal('stop')}),
  key.extend({action:z.literal('push-key')}),
  key.extend({action:z.literal('subscribe'),subscription}),
  key.extend({action:z.literal('unsubscribe')}),
  key.extend({action:z.literal('start'),from:station,via:station,to:station,first:leg,second:leg,
    preference:z.union([z.enum(['standard','extra','luggage']),z.int().min(1).max(30)])})
])
type Start = Extract<z.infer<typeof command>,{action:'start'}>
export type Watch = {
  revision?:number, subscription?:z.infer<typeof subscription>, lastPush?:number,
  delivery?:'accepted'|'failed'|'expired'
  slot:number, token:string, first:Selection, second:Selection, preference:Start['preference'],
  monitor:Monitor, checked:number, state:string, expiresAt:number, until:number
}
export type Store = {
  get:(slot:number)=>Promise<Watch|undefined>
  list:()=>Promise<Watch[]>
  save:(row:Watch,previous?:Watch)=>Promise<boolean>
  remove:(slot:number,token:string)=>Promise<void>
}
export function memoryStore():Store {
  const rows = new Map<number,Watch>()
  return {
    async get(slot){return rows.get(slot)},
    async list(){return [...rows.values()]},
    async save(row,previous){
      const current = rows.get(row.slot)
      if (previous ? current!==previous : current && current.expiresAt*1000>Date.now()) return false
      rows.set(row.slot,row)
      return true
    },
    async remove(slot,token){if (rows.get(slot)?.token===token) rows.delete(slot)}
  }
}

const path = (from:string,to:string,date:string)=>'/api/trains?'+new URLSearchParams({from,to,date})
type Reports = ReturnType<typeof createReports | typeof dynamoReports>
export function createWatches(store:Store,reports:Reports,api=createApi(),push:Push=createPush()) {
  async function save(row:Watch,old:Watch) {
    return store.save({...row,revision:(old.revision??0)+1},old)
  }
  async function deliver(row:Watch,message:Message) {
    if (!row.subscription) return row
    const delivery = await push.send(row.subscription,message).catch(()=>'failed' as const)
    const next = {...row,delivery,subscription:delivery==='expired' || row.monitor.stopped ? undefined : row.subscription}
    await save(next,row)
    return next
  }
  async function load(path:string) {
    const {body} = await api(new URL(path,'http://localhost'))
    if ('data' in body && Array.isArray(body.data)) return {rows:body.data as Leg[],at:body.fetchedAt}
  }
  async function vote(item:Selection,side:'arrival'|'departure',now:number) {
    const stop = item.leg[side]
    const trainId = item.leg.id
    try {
      const data = await reports.read(new URLSearchParams({trainId,scheduled:String(stop.scheduled)}),now)
      if (data) return {trainId,station:stop.station,type:stop.type,scheduled:stop.scheduled,
        ...data,at:stop.scheduled+data.delay}
    } catch { /* Missing community data must not disable official checks. */ }
  }
  async function evaluate(input:Pick<Watch,'slot'|'token'|'preference'>,first:Selection,second:Selection,old?:Watch):Promise<Watch> {
    const checked = Date.now()
    const votes = await Promise.all([vote(first,'arrival',checked),vote(second,'departure',checked)])
    const result = evaluateSelection(first,second,input.preference,checked,votes.filter(v=>v!=null))
    const event = observation(first,second,result,checked)
    const until = old?.until ?? second.leg.departure.scheduled+4*hour
    const monitor = advance(old?.monitor,{...event,expiresAt:Math.min(event.expiresAt,until)})
    // Re-fetch alternatives on each check. Persist only the selected services.
    return {slot:input.slot,token:input.token,preference:input.preference,
      lastPush:old?.lastPush,subscription:old?.subscription,delivery:old?.delivery,
      first:{...first,services:[]},second:{...second,services:[]},checked,monitor,until,
      state:result.state,expiresAt:Math.ceil(((monitor.stopped ? checked : until)+hour)/1000)}
  }
  function view(row:Watch) {
    return {status:200,data:{checked:row.checked,state:row.state,stopped:row.monitor.stopped,
      notifications:!!row.subscription,delivery:row.delivery,
      history:row.monitor.history,via:row.first.leg.arrival.station,first:row.first.leg.label,
      second:row.second.leg.label,departure:row.second.leg.departure.scheduled,preference:row.preference}}
  }
  async function handle(body:unknown) {
    const req = command.parse(body)
    if (req.action==='stop') {
      await store.remove(req.slot,req.token)
      return {status:204}
    }
    const existing = await store.get(req.slot)
    const now = Date.now()
    if (existing && existing.expiresAt*1000>now) {
      if (existing.token!==req.token) return {status:req.action==='start'?409:404}
      if (req.action==='read' || req.action==='start') return view(existing)
      if (req.action==='unsubscribe') {
        const next = {...existing,subscription:undefined,delivery:undefined}
        return await save(next,existing) ? view(next) : {status:409}
      }
      if (existing.monitor.stopped) return {status:410}
      if (req.action==='push-key') return {status:200,data:{publicKey:await push.publicKey()}}
      if (existing.lastPush && now-existing.lastPush<30000) return {status:429}
      const row = {...existing,subscription:req.subscription,lastPush:now,revision:(existing.revision??0)+1}
      if (!await store.save(row,existing)) return {status:409}
      return view(await deliver(row,{title:'Fog Mode alerts enabled',
        body:existing.first.leg.label+' → '+existing.second.leg.label+' · Last check: '+existing.state}))
    }
    if (req.action!=='start') return {status:404}
    const {from,via,to} = req
    if (new Set([from,via,to]).size!==3 || req.first.id===req.second.id) return {status:400}
    const a = path(from,via,req.first.date)
    const b = path(via,to,req.second.date)
    const [one,two] = await Promise.all([load(a),load(b)])
    if (!one || !two) return {status:503}
    const first = one.rows.find(t=>t.id===req.first.id)
    const second = two.rows.find(t=>t.id===req.second.id)
    if (!first || !second || !selectable(first,now) || !selectable(second,now,first) ||
      second.departure.scheduled>now+24*hour || second.departure.scheduled<=now-hour) return {status:422}
    const row = await evaluate(req,
      {leg:first,path:a,fetchedAt:one.at,observedAt:one.at,services:[]},
      {leg:second,path:b,fetchedAt:two.at,observedAt:two.at,services:two.rows})
    return await store.save(row) ? view(row) : {status:409}
  }
  async function tick() {
    const now = Date.now()
    const due = (await store.list()).filter(r=>!r.monitor.stopped && r.expiresAt*1000>now && now-r.checked>=45000)
    // All watches on a route share one provider request per run.
    const cache = new Map<string,ReturnType<typeof load>>()
    async function refresh(item:Selection,side:'arrival'|'departure') {
      if (!cache.has(item.path)) cache.set(item.path,load(item.path))
      const data = await cache.get(item.path)
      return data ? updateSelection(item,data.rows,data.at,side) : {...item,failed:true}
    }
    await Promise.all(due.map(async old=>{
      const [a,b] = await Promise.all([refresh(old.first,'arrival'),refresh(old.second,'departure')])
      const row = await evaluate(old,a,b,old)
      row.revision = (old.revision??0)+1
      // Only the worker which committed a new alert may send it.
      if (!await store.save(row,old)) return
      const notice = row.monitor.history[0]
      if (row.subscription && notice && notice.at!==old.monitor.history[0]?.at) {
        await deliver(row,{title:notice.title,body:row.second.leg.label+' at '+
          row.first.leg.arrival.station+' · '+notice.detail})
      }
    }))
    return due.length
  }
  return {handle,tick}
}
