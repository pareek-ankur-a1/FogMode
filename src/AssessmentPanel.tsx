import { AlertTriangle, ArrowRight, Bell, CheckCircle2, ChevronDown, Footprints, Radio, RefreshCw, TrainFront } from 'lucide-react'
import { go } from './navigation'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { evaluateSelection, updateSelection, type Selection, type TimingReading } from './assessment'
import { duration, localDate, time, transfer } from './journey'
import { type WalkPreference } from './walk'
import { advance, observation, pollInterval, type Monitor } from './monitor'
import { Sharing, useReports } from './Sharing'
import { SaveJourney } from './Background'

type Props = {
  visible: boolean
  first: Selection
  second: Selection
  station: string
  destination: string
  update: (first: Selection, second: Selection) => void
}

async function refresh(item: Selection, side: 'arrival'|'departure', signal: AbortSignal) {
  try {
    const response = await fetch(item.path, {signal:AbortSignal.any([signal, AbortSignal.timeout(15000)])})
    if (!response.ok) return {...item,failed:true}
    const body = await response.json()
    return updateSelection(item,body.data,body.fetchedAt,side)
  } catch {
    return {...item,failed:true}
  }
}

function Timing({item,side,reading}: {item:Selection,side:'arrival'|'departure',reading:TimingReading}) {
  const stop = item.leg[side]
  const report = reading.community
  const at = report?.at ?? stop.actual ?? stop.estimated
  const delta = at == null ? 0 : at - stop.scheduled
  const timing = at == null ? time(stop.scheduled) : time(at)
  const arrival = side==='arrival'
  return <div className="timing">
    <div className="time-block">
      <small>{arrival?'Arrive':'Depart'}</small>
      <b>{item.leg.cancelled ? 'Cancelled' : stop.unknownDelay && !stop.actual && !report ? 'Unknown' : timing}</b>
    </div>
    <div>
      <h3><TrainFront/>{item.leg.label} <span className="chip">Track {stop.plannedTrack||'?'}</span></h3>
      <p>{reading.label}{delta!==0 && !item.leg.cancelled && ' · '+duration(delta)+(delta>0?' late':' early')}</p>
      {report && <p className="source">{report.confidence} confidence · {report.contributors} {report.contributors===1?'rider':'riders'} · {time(report.observedAt)}</p>}
      {item.failed && <p role="alert">Refresh failed</p>}
    </div>
    <button onClick={()=>go(arrival?'first':'connection')} aria-label={arrival?'Change first train':'Change connecting train'}>Change</button>
  </div>
}

export function Assessment({first,second,station,destination,update,visible}: Props) {
  const [preference,setPreference] = useState<Exclude<WalkPreference,object>>('standard')
  const [now,setNow] = useState(Date.now)
  const [busy,setBusy] = useState(false)
  const [paused,setPaused] = useState(false)
  const [lastCheck,setLastCheck] = useState(()=>Math.min(first.fetchedAt,second.fetchedAt))
  const [sharing,setSharing] = useState(false)
  const [monitor,setMonitor] = useState<Monitor>()
  const controller = useRef<AbortController | null>(null)
  useEffect(()=>{
    const tick = () => setNow(Date.now())
    const timer = setInterval(tick,15000)
    document.addEventListener('visibilitychange',tick)
    return ()=>{
      clearInterval(timer)
      document.removeEventListener('visibilitychange',tick)
      controller.current?.abort()
    }
  },[])
  async function check() {
    if (controller.current) return
    setBusy(true)
    const request = new AbortController()
    controller.current = request
    const [a,b] = await Promise.all([
      refresh(first,'arrival',request.signal),refresh(second,'departure',request.signal)
    ])
    if (request.signal.aborted) return
    controller.current = null
    const completed = Date.now()
    update(a,b)
    setNow(completed)
    setLastCheck(completed)
    setBusy(false)
  }
  const ended = monitor?.journey === first.leg.id+'/'+second.leg.id && !!monitor.stopped
  const {estimates,recheck} = useReports(first,second,!paused && !ended)
  const result = useMemo(()=>evaluateSelection(first,second,preference,now,estimates),[first,second,preference,now,estimates])
  const event = useMemo(()=>observation(first,second,result,now),[first,second,result,now])
  const current = monitor?.journey === event.journey ? monitor : undefined
  const stopped = current?.stopped
  const interval = pollInterval(event)
  const due = lastCheck + interval
  useEffect(()=>{
    // Let a refresh finish before deciding whether its previous snapshot is stale.
    if (!paused && !busy) setMonitor(old=>advance(old,event))
  },[event,paused,busy])
  const autoCheck = useEffectEvent(check)
  useEffect(()=>{
    if (paused || stopped || busy) return
    const timer = setTimeout(()=>void autoCheck(),Math.max(0,due-Date.now()))
    return ()=>clearTimeout(timer)
  },[due,paused,stopped,busy])
  function toggleMonitoring() {
    if (paused) {
      setNow(Date.now())
      void check()
    } else {
      controller.current?.abort()
      controller.current = null
      setBusy(false)
      setMonitor(old=>old && {...old,pending:undefined})
    }
    setPaused(!paused)
  }
  const walk = result.walk.minutes
  const {state, margin, projected, allowance, alternative, backup} = result
  const reliesOnDelay = result.inbound.at + (walk+1)*60000 > second.leg.departure.scheduled
  const explanation = result.disrupted ? 'First service cancelled. Choose a new inbound train.'
    : state === 'Cancelled' ? 'The connecting service is cancelled.'
    : state === 'Departed' ? 'The connecting train has left. Check later services if you missed it.'
    : margin == null ? 'Timing cannot be confirmed. Refresh or check station boards.'
    : duration(margin*60000) + (margin < 0 ? ' short' : ' spare') + ' after walking and boarding.'
  return <div className="layout">
    <article className="panel results">
      <section className="summary" data-state={state} aria-live="polite">
        <small>Change at {station} · {transfer(first.leg,second.leg)} scheduled</small>
        <h2>{state==='On track'?<CheckCircle2/>:<AlertTriangle/>}{state}</h2>
        <p>{margin!=null && projected?'Estimated '+explanation:explanation}</p>
        {result.community && <p>Using rider reports. Confirm times at the station.</p>}
        {margin!=null && allowance>0 && <p>Includes {duration(allowance)} of caution for {result.community?'rider reports':'older estimates'}.</p>}
        {margin!=null && margin>=0 && reliesOnDelay && <p>Depends on the second train leaving late.</p>}
      </section>
      <section className="timeline">
        <Timing item={first} side="arrival" reading={result.inbound}/>
        <div className="walk"><Footprints/>{walk} min walk + 1 min to board</div>
        <Timing item={second} side="departure" reading={result.outbound}/>
      </section>
      {!result.disrupted && <section className="backup">
        <small>{backup?'Suggested backup':'Later services'}</small>
        {alternative ? <div className="bar"><div><h3>{time(alternative.departure.scheduled)} · {alternative.label} to {destination}</h3>
          <p>Track {alternative.departure.plannedTrack || 'unknown'} · {backup?.margin!=null ?
            backup.walkMinutes+' min walk · '+duration(backup.margin*60000)+' spare':'Reachability unknown'}</p></div>
          {backup && <button className="secondary" disabled={busy} onClick={()=>{
            setLastCheck(second.fetchedAt)
            setPaused(false)
            update(first,{...second,leg:alternative,observedAt:second.fetchedAt})
          }}>Use this train <ArrowRight/></button>}</div> :
          <p>{second.failed?'Refresh to check alternatives.':'No suitable later train on '+localDate(second.leg.departure.scheduled)+'. Try the next day.'}</p>}
      </section>}
      <section className="recheck">
        <div className="bar">
          <p>{stopped ? 'Ended · '+stopped : paused ? 'Tab checks paused' :
            busy ? 'Checking both trains…' : 'Next check at '+time(due)}</p>
          <div className="bar">
            {!stopped && <button onClick={toggleMonitoring}>{paused?'Resume':'Pause'}</button>}
            <button disabled={busy} onClick={check}><RefreshCw/>{busy?'Checking…':'Refresh times'}</button>
          </div>
        </div>
        <details>
          <summary>Timetable details <ChevronDown/></summary>
          {[first,second].map(item=><div className="detail" key={item.leg.id}>
            <strong>{item.leg.label} · {localDate(item.leg.departure.scheduled)}</strong>
            <p>{item.leg.departure.station} {time(item.leg.departure.scheduled)} → {item.leg.arrival.station} {time(item.leg.arrival.scheduled)}</p>
            <p>Fetched {time(item.fetchedAt)} · Observed since {time(item.observedAt)}</p>
          </div>)}
          <p>Prediction age at source is unknown. Track numbers are planned.</p>
        </details>
      </section>
    </article>
    <aside className="panel tools">
      {!stopped && <SaveJourney first={first} second={second} preference={preference}/>}
      <section>
        <h3><Footprints/>Walking time</h3>
        <label className="walk-label">Walking preference
          <select value={typeof preference==='number'?'custom':preference}
            onChange={e=>setPreference(e.target.value==='custom'?walk:e.target.value as typeof preference)}>
            <option value="standard">Standard</option>
            <option value="luggage">Heavy luggage (+2 min)</option>
            <option value="extra">Extra time (+3 min)</option>
            <option value="custom">Set my own walk</option>
          </select>
        </label>
        {typeof preference==='number' && <label>Walking time · {walk} min
          <input type="range" min="1" max="30" value={walk} onChange={e=>setPreference(e.target.valueAsNumber)}/>
        </label>}
        <p>{result.walk.reason.replace(/\.$/,'')}. Check station signs and lift availability.</p>
      </section>
      <section className="notices">
        <h3><Bell/>Journey alerts <span className="chip">{current?.history.length??0}</span></h3>
        <div role="log" aria-label="Journey alerts">
          {current?.history.map((notice,index)=><div className="notice" key={index+'-'+notice.at}>
            <time>{time(notice.at)}</time>
            <div><strong>{notice.title}</strong><p>{notice.detail}</p></div>
          </div>)}
        </div>
        {!current?.history.length && <p>No alerts for this connection yet.</p>}
      </section>
      {visible && !paused && !stopped && first.leg.arrival.actual==null &&
        !first.leg.cancelled && !second.leg.cancelled && second.leg.departure.actual==null &&
        <details className="community" onToggle={e=>setSharing(e.currentTarget.open)}><summary><Radio/> Share train progress <ChevronDown/></summary>
          {sharing && <Sharing key={event.journey} item={first} recheck={recheck}/>}
        </details>}
    </aside>
  </div>
}
