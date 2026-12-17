import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { assess } from './connection'
import { Planner } from './Planner'
import { estimateWalk } from './walk'
import './style.css'
import './planner.css'

const minute = 60000
const six = Date.parse('2026-12-17T16:00:00Z')
const now = six - 2 * minute
const formatter = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Helsinki'
})
const time = (at: number) => formatter.format(at)
const service = (offset: number, track: string) => ({
  id: 'I-' + offset, scheduled: six + offset * minute, track: track || 'unknown',
  walkMinutes: estimateWalk('TKL','2',track).minutes
})
const initial = { inbound: 7, outbound: 0, extra: 0, track:'5', feed: 'Fresh', cancelled: false }

function App() {
  const [simulation, switchMode] = useState(false)
  return <>
    <header><div className="wrap bar">
      <strong className="brand"><span className="mark">≋</span> Fog Mode</strong>
      <nav aria-label="Mode">
        <button aria-pressed={!simulation} onClick={()=>switchMode(false)}>Journey</button>
        <button aria-pressed={simulation} onClick={()=>switchMode(true)}>Simulator</button>
      </nav>
    </div></header>
    <div hidden={simulation}><Planner /></div>
    {simulation && <Simulator />}
  </>
}

function Simulator() {
  const [settings, set] = useState(initial)
  const { inbound, outbound, extra, track, feed, cancelled } = settings
  const arrival = six + inbound * minute
  const { main, state, backup, nextScheduled, stale } = assess({
    now, arrival, updatedAt: feed === 'Fresh' ? now : now - 6 * minute,
    extraMinutes: extra,
    connection: {...service(12,track), estimated: six + (12 + outbound) * minute, cancelled},
    alternatives: [22,32,42].map(offset=>service(offset,'5'))
  })
  const next = backup ?? (stale ? nextScheduled : undefined)
  const margin = main.margin!
  const walk = main.walkMinutes + extra
  const message = cancelled ? 'The airport train has been cancelled.'
    : stale ? 'Last report 6 minutes ago. Check the station board.'
    : margin < 0 ? 'You need ' + (walk + 1) + ' min to transfer. You have ' + (walk + 1 + margin) + ' min.'
    : arrival > main.scheduledDeadline ? 'You’re relying on the airport train leaving late.'
    : 'Arrive by ' + time(main.deadline) + ' to make your connection.'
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
          </section>
          <section className="trip">
            <div className="stop">
              <b>{time(arrival)}</b><div><strong>From Tampere</strong><p>{stale ? 'Last estimate' : 'Arrival'} · Track 2</p></div>
              {inbound > 0 && <em>+{inbound} min</em>}
            </div>
            <div className="walk">{walk} min walk &nbsp; + &nbsp; 1 min to board</div>
            <div className="stop">
              <b>{time(main.departure)}</b><div><strong>I · Helsinki Airport</strong><p>Departure · Track {main.track}</p></div>
              {cancelled ? <em>Cancelled</em> : outbound > 0 && <em>+{outbound} min</em>}
            </div>
          </section>
          <section className="backup" aria-live="polite">
            <small>{stale ? 'Next scheduled service' : 'Backup service'}</small>
            {next ? <><h3>{time(next.departure)} &nbsp; I · Helsinki Airport</h3>
              <p>Track {next.track} · {next.walkMinutes + extra} min walk · {stale ? 'Reachability unknown' : next.margin + ' min spare after boarding'}</p></> :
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
          <label>First train updates
            <select value={feed} onChange={e=>set({...settings,feed:e.target.value})}>
              <option value="Fresh">Updated just now</option>
              <option value="Stale">Last update 6 min ago</option>
            </select>
          </label>
          <label className="check"><input type="checkbox" checked={cancelled}
            onChange={e=>set({...settings,cancelled:e.target.checked})}/>Cancel connecting train</label>
        </aside>
      </div>
      <footer>Sample timetable and walking times · No live tracking or notifications</footer>
    </main>
  </>
}
createRoot(document.getElementById('root')!).render(<App/>)
