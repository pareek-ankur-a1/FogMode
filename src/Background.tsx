import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Selection } from './assessment'
import type { Monitor } from './monitor'
import { localDate, time } from './journey'

type Key = {slot:number,token:string}
type Status = {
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

export function Background({children}:{children:ReactNode}) {
  const [key,setKey] = useState(saved)
  const [status,setStatus] = useState<Status>()
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [now,setNow] = useState(Date.now)
  function forget() {
    localStorage.removeItem(name)
    setKey(null)
    setStatus(undefined)
    setError('')
  }
  useEffect(()=>{
    function sync(e:StorageEvent) {
      if (e.key===name) { setKey(saved()); setStatus(undefined); setError('') }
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
  return <Context.Provider value={{start,locked:!!key || busy,error}}>
    {key && <article><section className="notices">
      <div className="bar">
        <small>Background checks · Saved journey</small>
        <button disabled={busy} onClick={stop}>{status?.stopped?'Clear history':'Stop and remove'}</button>
      </div>
      {status ? <>
        <h3>{status.first} → {status.second} at {status.via}</h3>
        <p>{localDate(status.departure)} · {time(status.departure)} · Walk {typeof status.preference==='number'?status.preference+' min':status.preference}</p>
        <p role="status"><strong>{status.stopped ?? (now-status.checked>180000?'Check overdue':status.state)}</strong> · Last checked {time(status.checked)}</p>
        {status.history.map((notice,i)=><div className="notice" key={notice.at+'-'+i}>
          <time>{time(notice.at)}</time><div><strong>{notice.title}</strong><p>{notice.detail}</p></div>
        </div>)}
        {!status.history.length && <p>No background alerts yet.</p>}
      </> : <p>Loading saved journey…</p>}
      {error && <p role="alert">{error}</p>}
    </section></article>}
    {children}
  </Context.Provider>
}

export function SaveJourney(trip:Trip) {
  const context = useContext(Context)
  if (!context) return null
  return <div className="walk-settings">
    <div><small>Background checks</small>
      <p>Save these trains and walking preference for server checks after closing the tab.
        Return in this browser for alerts. No push notifications yet.</p>
      <p>Pausing or changing this trip leaves the saved journey unchanged.</p>
    </div>
    {context.locked ? <p>Manage the saved journey above.</p> : <>
      <button className="primary" onClick={()=>context.start(trip)}>Save for background checks</button>
      {context.error && <p role="alert">{context.error}</p>}
    </>}
  </div>
}
