import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Selection } from './assessment'
import type { Monitor } from './monitor'
import { name as stationName, time, type Station } from './journey'
import { day, go } from './navigation'
import { Bookmark, Bell, ArrowRight, TrainFront } from 'lucide-react'

type Key = {slot:number,token:string}
type Status = {
  notifications:boolean,delivery?:'accepted'|'expired'|'failed'
  checked:number, state:string, stopped?:string, history:Monitor['history'],
  via:string, first:string, second:string, departure:number, preference:string|number
}
type Trip = {first:Selection,second:Selection,preference:string|number}
const name = 'fog.background.v1'
const Context = createContext<{start:(trip:Trip)=>void,locked:boolean,error:string}|null>(null)
function saved():Key|null {
  try { return JSON.parse(localStorage.getItem(name) ?? 'null') } catch { return null }
}
function send(data:object) {
  return fetch('/api/watch',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(data),signal:AbortSignal.timeout(20000)})
}
function leg(item:Selection) {
  return {id:item.leg.id,date:new URL(item.path,location.origin).searchParams.get('date')}
}

const supported = window.isSecureContext && 'serviceWorker' in navigator &&
  'PushManager' in window && 'Notification' in window

async function subscribe(key:Key) {
  if (await Notification.requestPermission()!=='granted')
    throw new Error('Notifications are off. Allow them in site settings to try again.')
  const response = await send({...key,action:'push-key'})
  if (!response.ok) throw new Error('Push service unavailable. Try again shortly.')
  const {publicKey} = await response.json()
  const bytes = Uint8Array.from(atob(publicKey.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
  await navigator.serviceWorker.register('/push-sw.js')
  const {pushManager} = await navigator.serviceWorker.ready
  let current = await pushManager.getSubscription()
  const oldKey = current?.options.applicationServerKey
  if (current && (!oldKey || !bytes.every((b,i)=>new Uint8Array(oldKey)[i]===b))) {
    await current.unsubscribe()
    current = null
  }
  const sub = current ?? await pushManager.subscribe({applicationServerKey:bytes,userVisibleOnly:true})
  return send({...key,action:'subscribe',subscription:{endpoint:sub.endpoint,keys:sub.toJSON().keys}})
}

export function Background({children,show,stations}:{children:ReactNode,show:boolean,stations?:Station[]}) {
  const [key,setKey] = useState(saved)
  const [status,setStatus] = useState<Status>()
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [pushMessage,setPushMessage] = useState('')
  const [now,setNow] = useState(Date.now)
  function forget() {
    localStorage.removeItem(name)
    setKey(null)
    setStatus(undefined)
    setPushMessage('')
    setError('')
  }
  useEffect(()=>{
    function sync(e:StorageEvent) {
      if (e.key===name) { setKey(saved()); setStatus(undefined); setError(''); setPushMessage('') }
    }
    window.addEventListener('storage',sync)
    return ()=>window.removeEventListener('storage',sync)
  },[])
  useEffect(()=>{
    if (!key || busy) return
    let active = true
    async function read() {
      try {
        const response = await send({...key,action:'read'})
        if (!active) return
        if (response.status===404) return forget()
        if (!response.ok) throw Error()
        const data = await response.json()
        if (active) {setStatus(data);setError('');setNow(Date.now())}
      } catch { if (active) setError('Could not refresh background checks. Retrying shortly.') }
    }
    void read()
    const timer = setInterval(read,30000)
    return ()=>{active=false; clearInterval(timer)}
  },[key,busy])
  async function start({first,second,preference}:Trip) {
    setBusy(true)
    setError('')
    try {
      const token = crypto.randomUUID()
      const offset = crypto.getRandomValues(new Uint8Array(1))[0]%16
      for (let i=0;i<16;i++) {
        const next = {token,slot:(offset+i)%16}
        localStorage.setItem(name,JSON.stringify(next))
        const response = await send({...next,action:'start',preference,
          from:first.leg.departure.station,via:first.leg.arrival.station,to:second.leg.arrival.station,
          first:leg(first),second:leg(second)})
        if (!response.ok) {
          localStorage.removeItem(name)
          if (response.status===409) continue
          return setError(response.status===422 ? 'Choose a valid connection leaving within 24 hours.' :
            'Could not confirm both trains. Try again shortly.')
        }
        setStatus(await response.json())
        setKey(next)
        setNow(Date.now())
        go('saved')
        return
      }
      setError('All background checks are in use. Try again later.')
    } catch {
      setKey(saved())
      setError('Could not confirm the save. Check your connection and browser storage.')
    } finally {setBusy(false)}
  }
  async function stop() {
    setBusy(true)
    try {
      const response = await send({...key,action:'stop'})
      if (!response.ok) throw Error()
      forget()
    } catch {setError('Removal failed. Try again.')} finally {setBusy(false)}
  }
  async function togglePush(enable:boolean) {
    if (!key) return
    setBusy(true)
    setPushMessage('')
    try {
      const response = await (enable ? subscribe(key) : send({...key,action:'unsubscribe'}))
      if (response.status===429) return setPushMessage('Wait 30 seconds before trying again.')
      if (!response.ok) throw Error()
      const next:Status = await response.json()
      setStatus(next)
      if (!enable) setPushMessage('Notifications turned off for this journey.')
    } catch (err) {
      setPushMessage(err instanceof Error && err.message.startsWith('Notifications are off') ?
        err.message : 'Could not change notifications. Check browser permissions and try again.')
    } finally {setBusy(false)}
  }
  const interchange = stations?.find(s=>s.code===status?.via)
  return <Context.Provider value={{start,locked:!!key || busy,error}}>
    {show && <div className="wrap inside narrow">
      <h1 tabIndex={-1}>Saved trip</h1>
      {!key && <article className="panel empty"><Bookmark size={36}/>
        <h2>No trip saved yet</h2><p>Choose two trains, then save your trip to get alerts even after you close this tab.</p>
        <a className="primary" href="#/route">Plan a trip <ArrowRight/></a></article>}
    {key && <article className="panel saved"><section className="notices">
      <div className="bar">
        <small>Background checks · Saved journey</small>
        <button disabled={busy} onClick={stop}>{status?.stopped?'Clear history':'Stop and remove'}</button>
      </div>
      {status ? <>
        <div className="summary" role="status" data-state={status.stopped || now-status.checked>180000?'Uncertain':status.state}>
          <h2>{status.stopped ?? (now-status.checked>180000?'Check overdue':status.state)}</h2>
          <p>Last checked {time(status.checked)}</p>
        </div>
        <div className="bar"><h3><TrainFront/> {status.first} → {status.second} at {interchange?stationName(interchange):status.via}</h3>
        <span className="chip">{day(status.departure)} · Departs {time(status.departure)}</span></div>
        <p>Walking preference · {typeof status.preference==='number'?status.preference+' min':status.preference}</p>
        {!status.stopped && <div className="walk-settings">
          <div><small>Browser notifications</small>
            <p>{!supported ? 'Use a supported browser on HTTPS or localhost. On iPhone, open the app from your Home Screen.' :
              Notification.permission==='denied' ? 'Notifications blocked in browser settings. In-app alerts still work.' :
              status.delivery==='expired' ? 'Subscription expired. Enable again to reconnect.' :
              status.delivery==='failed' ? 'Last push failed. Check the alerts below.' :
              status.notifications ? 'Enabled for new journey alerts, even with this tab closed.' :
              'Enable to send a confirmation and new journey alerts. Train details may appear on your lock screen.'}</p>
            {pushMessage && <p role="status">{pushMessage}</p>}
          </div>
          {supported && !status.notifications && Notification.permission!=='denied' &&
            <button className="primary" disabled={busy} onClick={()=>togglePush(true)}>Enable notifications</button>}
          {status.notifications && <button disabled={busy} onClick={()=>togglePush(false)}>Turn off notifications</button>}
        </div>}
        <h3 className="alert-title"><Bell/> Alerts</h3>
        {status.history.map((notice,i)=><div className="notice" key={notice.at+'-'+i}>
          <time>{time(notice.at)}</time><div><strong>{notice.title}</strong><p>{notice.detail}</p></div>
        </div>)}
        {!status.history.length && <p>No background alerts yet.</p>}
      </> : <p>Loading saved journey…</p>}
      {error && <p role="alert">{error}</p>}
    </section></article>}
    </div>}
    {children}
  </Context.Provider>
}

export function SaveJourney(trip:Trip) {
  const context = useContext(Context)
  if (!context) return null
  return <section className="save">
    <h3><Bookmark/>Background checks</h3>
    {context.locked ? <><p>Changes here won’t affect your saved trip.</p><a href="#/saved">View saved trip →</a></> : <>
      <p>Keep checking after you close this tab. You can turn on notifications after saving.</p>
      <button className="primary" onClick={()=>context.start(trip)}>Save for background checks</button>
      {context.error && <p role="alert">{context.error}</p>}
    </>}
  </section>
}
