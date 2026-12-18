import { useEffect, useRef, useState } from 'react'
import { stationProgress, type CommunityEstimate, type Fix, type Station, type Train } from './community'
import type { Selection } from './assessment'
import { time } from './journey'

export function useReports(first:Selection,second:Selection,enabled:boolean) {
  const [estimates,setEstimates] = useState<CommunityEstimate[]>([])
  const [revision,reload] = useState(0)
  useEffect(()=>{
    if (!enabled) { setEstimates([]); return }
    const controller = new AbortController()
    const signal = controller.signal
    let timer:number
    async function read(item:Selection,side:'arrival'|'departure'):Promise<CommunityEstimate|null> {
      const stop = item.leg[side]
      const params = new URLSearchParams({trainId:item.leg.id,scheduled:String(stop.scheduled)})
      try {
        const response = await fetch('/api/community?' + params,{signal:AbortSignal.any([signal,AbortSignal.timeout(8000)])})
        const vote = response.ok && (await response.json()).data
        if (!vote) return null
        return {trainId:item.leg.id,station:stop.station,type:stop.type,scheduled:stop.scheduled,
          at:stop.scheduled+vote.delay,observedAt:vote.observedAt,contributors:vote.contributors,confidence:vote.confidence}
      } catch { return null }
    }
    async function poll() {
      const votes = await Promise.all([read(first,'arrival'),read(second,'departure')])
      if (signal.aborted) return
      setEstimates(votes.filter(v=>v!=null))
      timer = window.setTimeout(poll,30000)
    }
    void poll()
    return ()=>{controller.abort(); clearTimeout(timer)}
  },[first,second,enabled,revision])
  return {estimates,recheck:()=>reload(n=>n+1)}
}

function post(body:object) {
  return fetch('/api/community',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body),keepalive:true,signal:AbortSignal.timeout(8000)})
}

export function Sharing({item,recheck}:{item:Selection,recheck:()=>void}) {
  const [boarded,confirm] = useState(false)
  const [active,setActive] = useState(false)
  const [status,setStatus] = useState('')
  const cleanup = useRef<(()=>void)|null>(null)
  useEffect(()=>{
    const leave = ()=>cleanup.current?.()
    const visibility = ()=>{if(document.hidden) leave()}
    document.addEventListener('visibilitychange',visibility)
    window.addEventListener('pagehide',leave)
    return ()=>{
      document.removeEventListener('visibilitychange',visibility)
      window.removeEventListener('pagehide',leave)
      leave()
    }
  },[])

  async function start() {
    if (!boarded || cleanup.current) return
    if (!window.isSecureContext || !navigator.geolocation) {
      setStatus('Location needs HTTPS or localhost and a browser with GPS support.')
      return
    }
    const leg = item.leg
    const session = crypto.randomUUID()
    const controller = new AbortController()
    const signal = controller.signal
    let watch:number|undefined
    let fixes:Fix[] = []
    let lastAnchor = 0
    let pending:Promise<Response>|undefined
    const stop = ()=>{
      controller.abort()
      if (watch != null) navigator.geolocation.clearWatch(watch)
      fixes = []
      cleanup.current = null
      if (pending) void pending.catch(()=>null).then(()=>post({session})).then(recheck).catch(()=>{})
    }
    function finish(message:string) {
      stop()
      setActive(false)
      confirm(false)
      setStatus(message)
    }
    cleanup.current = ()=>finish('GPS off. Reports expire within two minutes.')
    setActive(true)
    setStatus('Checking the route…')
    try {
      const get = async (path:string)=>{
        const r = await fetch(path,{signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])})
        if (!r.ok) throw Error()
        return (await r.json()).data
      }
      const [train,stations]:[Train,Station[]] = await Promise.all([
        get('/api/trains/'+leg.date+'/'+leg.number),get('/api/stations')
      ])
      if (signal.aborted) return
      const target = train.stops.findIndex(s=>s.station===leg.arrival.station &&
        s.type==='ARRIVAL' && s.scheduled===leg.arrival.scheduled)
      if (train.cancelled || target<0 || train.stops[target].actual!=null || train.stops[target].cancelled ||
        new Set(train.stops.slice(0,target).filter(s=>!s.cancelled).map(s=>s.station)).size<2) {
        finish('This leg has ended or lacks two earlier stops. GPS is off.')
        return
      }
      setStatus('Waiting for location permission and a GPS reading…')
      watch = navigator.geolocation.watchPosition(async position=>{
        if (signal.aborted) return
        const now = Date.now()
        const {latitude,longitude,accuracy} = position.coords
        if (accuracy>75) { setStatus('Waiting for better GPS accuracy…'); return }
        fixes = fixes.filter(f=>now-f.at<=1800000).slice(-1799)
        fixes.push({trainId:leg.id,session,at:Math.floor(position.timestamp),latitude,longitude,accuracy})
        const sample = stationProgress(train,leg.arrival,stations,fixes,now)?.[0]
        if (!sample || sample.anchor<=lastAnchor) {
          if (!lastAnchor) setStatus('GPS on · Waiting for two consecutive station visits.')
          return
        }
        lastAnchor = sample.anchor
        // Only derived timings leave the device. Never serialize the fixes.
        pending = post({session,trainId:leg.id,...sample})
        try {
          const response = await pending
          if (signal.aborted) return
          if (!response.ok) throw Error()
          setStatus('GPS on · Last delay report sent at ' + time(now))
          recheck()
        } catch {
          if (!signal.aborted) finish('Could not share this report. GPS is off.')
        }
      },error=>{
        if (!signal.aborted) finish(error.code===1 ? 'Permission denied. GPS is off.' : 'Location unavailable. GPS is off.')
      },{enableHighAccuracy:true,maximumAge:0,timeout:30000})
    } catch {
      if (!signal.aborted) finish('Could not start sharing. Check your connection and location settings.')
    }
  }

  return <section className="sharing">
    <small>Optional · Community tracking</small>
    <h3>Help riders connecting to {item.leg.label}</h3>
    <p>GPS stays on this device. After two stops, Fog Mode sends the train, stop timing, delay and a random session ID. Reports inform estimates for two minutes. Database cleanup may take several days. Other riders see only the estimate and report count.</p>
    {!active && <label className="check"><input type="checkbox" checked={boarded}
      onChange={e=>confirm(e.target.checked)}/>I’m on this train · {item.leg.label} #{item.leg.number}</label>}
    <div className="bar recheck">
      <p role="status">{status || 'GPS off · Keep this page visible while sharing.'}</p>
      {active ? <button className="primary" onClick={()=>cleanup.current?.()}>Stop sharing</button> :
        <button className="primary" disabled={!boarded} onClick={start}>Start sharing</button>}
    </div>
  </section>
}
