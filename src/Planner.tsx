import { useEffect, useState } from 'react'
import { Assessment } from './AssessmentPanel'
import { Background } from './Background'
import type { Selection } from './assessment'
import { display, localDate, name, nextDay, resolve, selectable, time, transfer, type Station, type Leg } from './journey'

function useList<T>(path: string) {
  const [data, setData] = useState<T[]>()
  const [fetchedAt, setFetchedAt] = useState(0)
  const [error, setError] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    fetch(path, { signal: controller.signal }).then(async response => {
      if (!response.ok) throw Error()
      const body = await response.json()
      if (!Array.isArray(body.data)) throw Error()
      if (!controller.signal.aborted) {
        setFetchedAt(body.fetchedAt)
        setData(body.data)
      }
    }).catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [path, attempt])
  const failure = error && <p role="alert">Railway data unavailable. <button type="button"
    onClick={() => { setError(false); retry(attempt + 1) }}>Try again</button></p>
  return { data, failure, fetchedAt }
}

const labels = ['From', 'Change at', 'To']
const sample = ['TPE', 'TKL', 'LEN']
type Search = { from: Station, via: Station, to: Station, date: string }

export function Planner({visible}:{visible:boolean}) {
  const { data, failure } = useList<Station>('/api/stations')
  const [fields, setFields] = useState(['','',''])
  const [date, setDate] = useState(() => localDate(Date.now()))
  const [search, setSearch] = useState<Search>()
  const [revision, refresh] = useState(0)
  const [error, setError] = useState('')
  function clear() {
    setError('')
    setSearch(undefined)
  }
  return <main className="wrap planner">
    <Background>
    <article>
      <section className="summary">
        <img src="/rail.svg" alt=""/>
        <small>Finland · Railway timetable</small>
        <h1>Plan your connection</h1>
        <p>Choose two trains for your journey home.</p>
      </section>
      <form onSubmit={event => {
        event.preventDefault()
        const [from, via, to] = fields.map(field => resolve(data ?? [], field))
        if (!from || !via || !to) return setError('Select each station from the list or enter its code.')
        if (new Set([from.code,via.code,to.code]).size !== 3) return setError('Choose three different stations.')
        setError('')
        setFields([from,via,to].map(display))
        setSearch({ from,via,to,date })
        refresh(v=>v+1)
      }}>
        <div className="fields">
          {labels.map((label,i) => <label key={label}>{label}
            <input required type="search" list="stations" autoComplete="off" disabled={!data}
              placeholder={['Tampere','Tikkurila','Helsinki Airport'][i]} value={fields[i]}
              onFocus={e=>e.target.select()} onChange={e=>{
                clear()
                setFields(fields.map((v,j)=>i===j ? e.target.value : v))
              }}/>
          </label>)}
          <label>Travel date<input required type="date" min={localDate(Date.now())} value={date}
            onChange={e=>{clear(); setDate(e.target.value)}}/></label>
        </div>
        <datalist id="stations">{data?.map(s=><option key={s.code} value={display(s)}/>)}</datalist>
        {failure || (!data && <p role="status">Loading stations…</p>)}
        {error && <p role="alert">{error}</p>}
        <div className="bar">
          <button type="button" disabled={!data} onClick={()=>{
            clear()
            setFields(sample.map(code => {
              const s = data?.find(item => item.code === code)
              return s ? display(s) : code
            }))
          }}>Use example route</button>
          <button className="primary" disabled={!data}>Find trains →</button>
        </div>
      </form>
    </article>
    {search && <Picker key={revision} {...search} visible={visible}/>}
    </Background>
    <footer>Helsinki time · Scheduled services and planned tracks from <a href="https://www.digitraffic.fi/en/railway-traffic/">Fintraffic / Digitraffic</a> · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a></footer>
  </main>
}

function Picker({from,via,to,date,visible}: Search & {visible:boolean}) {
  const [inbound, chooseFirst] = useState<Selection>()
  const [outbound, chooseSecond] = useState<Selection>()
  const first = inbound?.leg
  const second = outbound?.leg
  const [tomorrow, changeDay] = useState(false)
  const day = first ? localDate(first.arrival.scheduled) : date
  const departureDay = tomorrow ? nextDay(day) : day
  return <article className="results">
    {first && <Selected leg={first} from={from} to={via} edit={()=>{
      chooseFirst(undefined); chooseSecond(undefined); changeDay(false)
    }}/>}
    {first && second && inbound && outbound ? <>
      <Selected leg={second} from={via} to={to} edit={()=>chooseSecond(undefined)}/>
      <Assessment visible={visible} first={inbound} second={outbound} station={name(via)} destination={name(to)}
        update={(a,b)=>{chooseFirst(a); chooseSecond(b)}}/>
    </> : <section>
      <small>{first ? '02 · Connecting train' : '01 · First train'}</small>
      <h3>{name(first ? via : from)} → {name(first ? to : via)}</h3>
      <div className="bar"><p>{departureDay} · Scheduled times</p>
        {first && <button onClick={()=>changeDay(!tomorrow)}>{tomorrow ? 'Arrival day' : 'Next day'}</button>}
      </div>
      <Options key={(first?.id ?? '') + departureDay} from={first ? via : from} to={first ? to : via}
        date={departureDay} first={first} choose={first ? chooseSecond : chooseFirst}/>
    </section>}
  </article>
}

function schedule(leg: Leg) {
  const end = leg.arrival.scheduled
  return time(leg.departure.scheduled) + ' → ' + time(end) +
    (localDate(leg.departure.scheduled) === localDate(end) ? '' : ' (+1 day)')
}

function Selected({leg,from,to,edit}: {leg:Leg,from:Station,to:Station,edit:()=>void}) {
  return <section className="bar">
    <div><small>{leg.label} · {localDate(leg.departure.scheduled)}</small>
      <h3>{schedule(leg)}</h3><p>{name(from)} → {name(to)}</p></div>
    <button onClick={edit}>Change</button>
  </section>
}

function Options({from,to,date,first,choose}: Omit<Search,'via'> & {first?:Leg,choose:(choice:Selection)=>void}) {
  const params = new URLSearchParams({from:from.code,to:to.code,date})
  const path = '/api/trains?' + params
  const {data,failure,fetchedAt} = useList<Leg>(path)
  const [limit, show] = useState(6)
  if (failure) return failure
  if (!data) return <p role="status">Finding services…</p>
  const now = Date.now()
  const available = data.filter(leg=>selectable(leg,now,first))
  if (!available.length) return <p role="status">No available direct trains. Try another date or interchange.</p>
  return <>
    {available.slice(0,limit).map(leg=><button key={leg.id} className="choice"
      onClick={()=>choose({leg,services:data,path,fetchedAt,observedAt:fetchedAt})}>
      <span>{leg.label}</span><strong>{schedule(leg)}</strong>
      <span>{first ? transfer(first, leg) + ' to change' :
        leg.departure.actual != null ? 'In progress' : 'Track ' + (leg.departure.plannedTrack || 'unknown')}</span>
      <span>Select →</span>
    </button>)}
    {limit < available.length && <button onClick={()=>show(limit+10)}>Show later trains</button>}
  </>
}
