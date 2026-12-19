import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { initial, simulate } from './simulation'
import { Planner } from './Planner'
import { time, duration } from './journey'
import './style.css'
import './planner.css'

function App() {
  const [simulation, switchMode] = useState(false)
  useEffect(()=>{
    function open(event:MessageEvent) {
      if (event.data==='open-journey') {
        switchMode(false)
        window.scrollTo(0,0)
      }
    }
    navigator.serviceWorker?.addEventListener('message',open)
    return ()=>navigator.serviceWorker?.removeEventListener('message',open)
  },[])
  return <>
    <header><div className="wrap bar">
      <strong className="brand"><span className="mark">≋</span> Fog Mode</strong>
      <nav aria-label="Mode">
        <button aria-pressed={!simulation} onClick={()=>switchMode(false)}>Journey</button>
        <button aria-pressed={simulation} onClick={()=>switchMode(true)}>Simulator</button>
      </nav>
    </div></header>
    <div hidden={simulation}><Planner visible={!simulation}/></div>
    {simulation && <Simulator />}
  </>
}

function Simulator() {
  const [settings, set] = useState(initial)
  const { track, feed, cancelled, riders } = settings
  const {inbound,outbound,state,margin,backup,alternative,allowance,walk} = simulate(settings)
  const source = feed==='Outgoing' ? outbound : inbound
  const report = source.community
  const message = cancelled ? 'The airport train has been cancelled.'
    : margin == null ? 'Last report 6 minutes ago. Check the station board.'
    : duration(margin*60000) + (margin<0?' short':' spare') + ' after walking and boarding.'
  const sliders = [
    ['inbound', 'First train delay', 12], ['outbound', 'Airport train delay', 9],
    ['extra', 'Extra walking time', 8]
  ] as const

  return <>
    <main className="wrap">
      <div className="heading">
        <div><small>Thursday, 17 December</small><h1>Tampere <span>→</span> Helsinki Airport</h1></div>
        <span className="clock">17:58 · Helsinki time</span>
      </div>
      <div className="layout">
        <article>
          <section className="summary" aria-live="polite">
            <img src="/rail.svg" alt=""/>
            <small>Connection at Tikkurila</small>
            <h2 data-state={state}>{state}</h2>
            <p>{message}</p>
            {report && <p>Includes {duration(allowance)} of caution.</p>}
          </section>
          <section className="trip">
            <div className="stop">
              <b>{time(inbound.at)}</b><div><strong>From Tampere</strong><p>{inbound.label} · Track 2</p></div>
              {inbound.label==='Community' ? <em>+8 min</em> : settings.inbound>0 && <em>+{settings.inbound} min</em>}
            </div>
            <div className="walk">{walk.minutes} min walk &nbsp; + &nbsp; 1 min to board</div>
            <div className="stop">
              <b>{time(outbound.at)}</b><div><strong>I · Helsinki Airport</strong><p>{outbound.label} · Track {track || 'unknown'}</p></div>
              {cancelled ? <em>Cancelled</em> : outbound.label==='Community' ? <em>+10 min</em> : settings.outbound>0 && <em>+{settings.outbound} min</em>}
            </div>
          </section>
          <section className="sharing" aria-live="polite">
            <small>Simulation · Timing source</small>
            <h3>{cancelled ? 'Official cancellation' : report ? 'Community estimate' :
              feed==='Fresh' ? 'Official estimates' : 'Waiting for reports'}</h3>
            <p>{report ? report.contributors + ' simulated rider' + (report.contributors===1?'':'s') +
              ' · ' + report.confidence + ' confidence · observed ' + time(report.observedAt)
              : feed==='Fresh' ? 'Current railway updates take priority.' : 'Check station boards.'}</p>
            {report && feed==='Outgoing' && <p>Do not rely on an unconfirmed departure delay.</p>}
          </section>
          <section className="backup" aria-live="polite">
            <small>{backup ? 'Backup service' : 'Next scheduled service'}</small>
            {alternative ? <><h3>{time(alternative.departure.scheduled)} &nbsp; I · Helsinki Airport</h3>
              <p>Track {alternative.departure.plannedTrack} · {backup?.margin!=null ?
                backup.walkMinutes + ' min walk · ' + duration(backup.margin*60000) + ' spare after boarding' : 'Reachability unknown'}</p></> :
              <p>No reachable service in this sample.</p>}
          </section>
        </article>
        <aside>
          <div className="bar"><h3>Trip simulator</h3><button onClick={()=>set(initial)}>Reset</button></div>
          {sliders.map(([key,label,max])=><label key={key}>
            <span className="bar">{label}<output>{settings[key]} min</output></span>
            <input type="range" min="0" max={max} value={settings[key]} disabled={key==='outbound' && cancelled}
              onChange={e=>set({...settings,[key]:e.target.valueAsNumber})}/>
          </label>)}
          <label>Connecting track
            <select value={track} onChange={e=>set({...settings,track:e.target.value})}>
              <option value="2">2 · Same track</option>
              <option value="3">3 · Shared platform</option>
              <option value="5">5 · Change platforms</option>
              <option value="">Unknown track</option>
            </select>
          </label>
          <label>Official updates
            <select value={feed} onChange={e=>set({...settings,feed:e.target.value})}>
              <option value="Fresh">Both trains updated</option>
              <option value="Stale">First train outage</option>
              <option value="Outgoing">Connecting train outage</option>
            </select>
          </label>
          <label>Simulated GPS reports
            <select value={riders} onChange={e=>set({...settings,riders:Number(e.target.value)})}>
              <option value="0">No riders</option>
              <option value="1">1 rider</option>
              <option value="3">3 riders</option>
            </select>
          </label>
          <p className="demo-note">Simulated riders report an 8 min inbound or 10 min outbound delay. No device GPS used.</p>
          <label className="check"><input type="checkbox" checked={cancelled}
            onChange={e=>set({...settings,cancelled:e.target.checked})}/>Cancel connecting train</label>
        </aside>
      </div>
      <footer>Sample timetable and walking times · No live tracking or notifications</footer>
    </main>
  </>
}
createRoot(document.getElementById('root')!).render(<App/>)
