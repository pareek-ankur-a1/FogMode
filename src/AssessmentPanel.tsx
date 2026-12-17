import { useEffect, useRef, useState } from 'react'
import { evaluateSelection, updateSelection, type Selection } from './assessment'
import { duration, localDate, time, transfer } from './journey'
import { type WalkPreference } from './walk'

type Props = {
  first: Selection
  second: Selection
  station: string
  destination: string
  update: (first: Selection, second: Selection) => void
}

async function refresh(item: Selection, side: 'arrival'|'departure', signal: AbortSignal) {
  try {
    const response = await fetch(item.path, {signal})
    if (!response.ok) return {...item,failed:true}
    const body = await response.json()
    return updateSelection(item,body.data,body.fetchedAt,side)
  } catch {
    return {...item,failed:true}
  }
}

function Timing({item,side,label}: {item:Selection,side:'arrival'|'departure',label:string}) {
  const stop = item.leg[side]
  const at = stop.actual ?? stop.estimated
  const delta = at == null ? 0 : at - stop.scheduled
  const timing = at == null ? time(stop.scheduled) : time(at)
  return <div>
    <small>{side} · {item.leg.label}</small>
    <h3>{item.leg.cancelled ? 'Cancelled' : stop.unknownDelay && !stop.actual ? 'Unknown' : timing}</h3>
    <p>{label}{delta !== 0 && !item.leg.cancelled && ' · ' + duration(delta) + (delta > 0 ? ' late' : ' early')}</p>
    <p>Scheduled {time(stop.scheduled)} · Track {stop.plannedTrack || 'unknown'}</p>
    <p>Fetched {time(item.fetchedAt)}</p>
    {stop.estimated != null && stop.actual == null && <p>Estimate seen since {time(item.observedAt)}</p>}
    {item.failed && <p role="alert">Refresh failed. Showing last data.</p>}
  </div>
}

export function Assessment({first,second,station,destination,update}: Props) {
  const [preference,setPreference] = useState<WalkPreference>('standard')
  const [now,setNow] = useState(Date.now)
  const [busy,setBusy] = useState(false)
  const controller = useRef<AbortController | null>(null)
  useEffect(()=>{
    // Age the displayed snapshot without polling the railway service.
    const tick = setInterval(()=>setNow(Date.now()),15000)
    return ()=>{ clearInterval(tick); controller.current?.abort() }
  },[])
  async function check() {
    setBusy(true)
    const request = new AbortController()
    controller.current = request
    const [a,b] = await Promise.all([
      refresh(first,'arrival',request.signal),refresh(second,'departure',request.signal)
    ])
    if (request.signal.aborted) return
    update(a,b)
    setNow(Date.now())
    setBusy(false)
  }
  const result = evaluateSelection(first,second,preference,now)
  const walk = result.walk.minutes
  const {state, margin, projected, allowance, alternative, backup} = result
  const reliesOnDelay = result.inbound.at + (walk+1)*60000 > second.leg.departure.scheduled
  const explanation = result.disrupted ? 'First service cancelled. Choose a new inbound train.'
    : state === 'Cancelled' ? 'The connecting service is cancelled.'
    : state === 'Departed' ? 'The connecting train has left. Check later services if you missed it.'
    : margin == null ? 'Timing cannot be confirmed. Refresh or check station boards.'
    : duration(margin*60000) + (margin < 0 ? ' short' : ' spare') + ' after walking and boarding.'
  return <>
    <section className="assessment" aria-live="polite">
      <small>{transfer(first.leg,second.leg)} scheduled transfer · {station}</small>
      <h2 data-state={state}>{margin != null && projected ? 'Projected · ' : ''}{state}</h2>
      <p>{explanation}</p>
      {margin != null && allowance > 0 && <p>Includes {duration(allowance)} of caution for aging estimates.</p>}
      {margin != null && margin >= 0 && reliesOnDelay && <p>Depends on the second train leaving late.</p>}
    </section>
    <section>
      <div className="timings">
        <Timing item={first} side="arrival" label={result.inbound.label}/>
        <Timing item={second} side="departure" label={result.outbound.label}/>
      </div>
      <div className="walk-settings">
        <div aria-live="polite">
          <small>Estimated transfer</small>
          <h3>{walk} min walk + 1 min to board</h3>
          <p>{result.walk.reason}</p>
        </div>
        <label>Walking preference
          <select value={typeof preference === 'number' ? 'custom' : preference}
            onChange={e=>setPreference(e.target.value === 'custom' ? walk : e.target.value as WalkPreference)}>
            <option value="standard">Standard</option>
            <option value="luggage">Heavy luggage (+2 min)</option>
            <option value="extra">Extra time (+3 min)</option>
            <option value="custom">Set my own walk</option>
          </select>
        </label>
        {typeof preference === 'number' && <label>Walking time for all trains · {walk} min
          <input type="range" min="1" max="30" value={walk} onChange={e=>setPreference(e.target.valueAsNumber)}/>
        </label>}
        <p>Based on planned tracks. Check station signs for changes and lift availability.</p>
      </div>
      <div className="bar recheck">
        <p>Manual check · Alerts off<br/>Prediction age at source is unknown.</p>
        <button className="primary" disabled={busy} onClick={check}>{busy ? 'Checking…' : 'Refresh times'}</button>
      </div>
    </section>
    {!result.disrupted && <section className="backup" aria-live="polite">
      <small>{backup ? 'Suggested backup' : 'Later services'}</small>
      {alternative ? <>
        <h3>{time(alternative.departure.scheduled)} · {alternative.label} to {destination}</h3>
        <p>Scheduled · Track {alternative.departure.plannedTrack || 'unknown'} · {backup?.margin != null
          ? backup.walkMinutes + ' min walk · ' + duration(backup.margin*60000) + ' spare after boarding' : 'Reachability unknown'}</p>
        {backup && <button disabled={busy} onClick={()=>update(first,{...second,leg:alternative,observedAt:second.fetchedAt})}>Use this train →</button>}
      </> : <p>{second.failed ? 'Refresh to check alternatives.' :
        'No suitable later service found for ' + localDate(second.leg.departure.scheduled) + '. Try the next day.'}</p>}
    </section>}
  </>
}
