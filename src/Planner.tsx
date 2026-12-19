import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, ArrowRightLeft, BellRing, CalendarDays, Check, ChevronRight, Circle, Clock3, MapPin, Route, TrainFront, WandSparkles } from 'lucide-react'
import { Assessment } from './AssessmentPanel'
import { Background } from './Background'
import type { Selection } from './assessment'
import { display, localDate, name as fullName, nextDay, resolve, selectable, time, transfer, type Station, type Leg } from './journey'
import { go, steps, day, type Page } from './navigation'

type Search = {from:Station,via:Station,to:Station,date:string}
type Plan = {route?:Search,first?:Selection,second?:Selection}
const cache = 'fog.plan.v1'
const name = (s:Station)=>s.code==='LEN'?'Helsinki Airport':fullName(s)
function restore():Plan {
  try {
    const plan = JSON.parse(sessionStorage.getItem(cache) ?? '{}')
    if (plan.route?.date && plan.route.date < localDate(Date.now()-86400000)) return {}
    return plan
  } catch { return {} }
}
function useList<T>(path:string) {
  const [data,setData] = useState<T[]>()
  const [fetchedAt,setFetchedAt] = useState(0)
  const [error,setError] = useState(false)
  const [attempt,retry] = useState(0)
  useEffect(()=>{
    const controller = new AbortController()
    fetch(path,{signal:controller.signal}).then(async response=>{
      if (!response.ok) throw Error()
      const body = await response.json()
      if (!Array.isArray(body.data)) throw Error()
      if (!controller.signal.aborted) { setFetchedAt(body.fetchedAt);setData(body.data) }
    }).catch(()=>{if (!controller.signal.aborted) setError(true)})
    return ()=>controller.abort()
  },[path,attempt])
  const failure = error && <p role="alert">Railway data unavailable. <button type="button"
    onClick={()=>{setError(false);retry(attempt+1)}}>Try again</button></p>
  return {data,failure,fetchedAt}
}

const labels = ['From','Change at','To']
const icons = [Circle,ArrowRightLeft,MapPin]
const sample = ['TPE','TKL','LEN']
const titles = ['Route','First train','Connecting train','Overview']

function Progress({page}:{page:Page}) {
  const current = steps.findIndex(s=>s===page)
  return <ol className="progress" aria-label="Journey steps">
    {steps.map((step,i)=><li key={step} aria-current={i===current?'step':undefined} className={i<current?'done':''}>
      <button type="button" aria-label={titles[i]} disabled={i>=current} onClick={()=>go(step)}>
        <b>{i<current?<Check/>:i+1}</b><span>{titles[i]}</span>
      </button>
    </li>)}
  </ol>
}

function RouteForm({initial,onSearch,stations}:{initial?:Search,onSearch:(s:Search)=>void,stations:ReturnType<typeof useList<Station>>}) {
  const {data,failure} = stations
  const [fields,setFields] = useState(()=>initial?[initial.from,initial.via,initial.to].map(name):['','',''])
  const [date,setDate] = useState(()=>initial?.date ?? localDate(Date.now()))
  const [error,setError] = useState('')
  return <>
    <div className="hero">
      <div className="wrap">
        <div className="hero-copy">
          <small><i className="flag"/> Finland rail planner</small>
          <h1 tabIndex={-1}>Plan your connection<span>.</span></h1>
          <p>Check if you’ll make your second train and find a backup if you’re running late.</p>
        </div>
      </div>
    </div>
    <div className="wrap home">
      <form className="panel booking" onSubmit={event=>{
        event.preventDefault()
        const [from,via,to] = fields.map(field=>resolve(data ?? [],field))
        if (!from || !via || !to) return setError('Choose a station from the list or enter its code.')
        if (new Set([from.code,via.code,to.code]).size!==3) return setError('Choose three different stations.')
        onSearch({from,via,to,date})
      }}>
        <div className="bar form-head">
          <Progress page="route"/>
          <button className="example" type="button" disabled={!data} onClick={()=>{
            setError('')
            setFields(sample.map(code=>{const station=data?.find(s=>s.code===code);return station?name(station):code}))
          }}><WandSparkles/>Use example route</button>
        </div>
        <div className="fields">
          {labels.map((label,i)=>{
            const Icon = icons[i]
            return <label key={label}>{label}
              <span className="control"><Icon/>
                <input required type="search" list="stations" autoComplete="off" disabled={!data}
                  placeholder={['Departure station','Transfer station','Destination'][i]}
                  onBlur={e=>{
                    const found = resolve(data??[],e.currentTarget.value)
                    if (found) setFields(old=>old.map((v,j)=>i===j?name(found):v))
                  }}
                  value={fields[i]} onFocus={e=>e.target.select()} onChange={e=>{
                    setError('')
                    const value = e.target.value
                    setFields(fields.map((v,j)=>i===j?value:v))
                  }}/>
              </span>
            </label>
          })}
          <label>Travel date
            <span className="control calendar"><CalendarDays/>{date?day(Date.parse(date)):'Select date'}
              <input type="date" required min={localDate(Date.now())} value={date}
                onClick={e=>{try {e.currentTarget.showPicker()} catch { /* native picker */ }}}
                onChange={e=>setDate(e.target.value)}/>
            </span>
          </label>
          <button className="primary" disabled={!data}>Find trains <ArrowRight/></button>
        </div>
        <datalist id="stations">{data?.map(s=><option key={s.code} value={display(s)}/>)}</datalist>
        {failure || (!data && <p role="status">Loading stations…</p>)}
        {error && <p role="alert">{error}</p>}
      </form>
      <section className="guide">
        <h2>How it works</h2>
        <div className="tips">
          <div><span><Route/></span><div><h3>Choose your trains</h3><p>Pick the two trains you’ll take and where you’ll change.</p></div></div>
          <div><span><Clock3/></span><div><h3>Check your transfer</h3><p>See how much time you have after walking between platforms.</p></div></div>
          <div><span><BellRing/></span><div><h3>Get a heads-up</h3><p>Save your trip for alerts and a backup train if plans change.</p></div></div>
        </div>
      </section>
    </div>
  </>
}

export function Planner({page}:{page:Page}) {
  const stations = useList<Station>('/api/stations')
  const [plan,update] = useState(restore)
  const {route,first,second} = plan
  const [tomorrow,changeDay] = useState(false)
  const choosing = page==='first' || page==='connection'
  const arrival = first && localDate(first.leg.arrival.scheduled)
  const departure = tomorrow && arrival ? nextDay(arrival) : arrival
  useEffect(()=>{
    try { sessionStorage.setItem(cache,JSON.stringify(plan)) } catch { /* still usable in memory */ }
  },[plan])
  useEffect(()=>{
    if (page==='saved'||page==='simulator'||page==='route') return
    if (!route || (page!=='first' && !first) || (page==='overview' && !second))
      location.replace('#/route')
  },[page,route,first,second])
  return <main hidden={page==='simulator'} className="planner">
    <Background show={page==='saved'} stations={stations.data}>
      <div hidden={page!=='route'}><RouteForm initial={route} stations={stations} onSearch={route=>{
        changeDay(false); update({route});go('first')
      }}/></div>
      {choosing && route && <div className="wrap inside narrow">
        <Progress page={page}/>
        <button className="back" onClick={()=>go(page==='first'?'route':'first')}><ArrowLeft/>{page==='first'?'Edit route':'First train'}</button>
        <h1 tabIndex={-1}>{page==='first'?'Choose your first train':'Choose your connecting train'}</h1>
        {page==='connection' && first && <div className="selected bar">
          <span><Check/> {first.leg.label} arrives at {name(route.via)} at {time(first.leg.arrival.scheduled)}</span>
          <button onClick={()=>go('first')}>Change</button>
        </div>}
        {page==='first' ? <Options from={route.from} to={route.via} date={route.date}
          choose={first=>{changeDay(false);update({route,first});go('connection')}}/> :
          first && departure && <Options key={departure} from={route.via} to={route.to} date={departure} first={first.leg}
            toggle={()=>changeDay(!tomorrow)} tomorrow={tomorrow}
            choose={second=>{update({route,first,second});go('overview')}}/>}
      </div>}
      {route && first && second && !choosing && page!=='route' && <div className="wrap inside" hidden={page!=='overview'}>
        <Progress page="overview"/>
        <div className="heading">
          <div><small>{day(first.leg.departure.scheduled)} · Trip overview</small>
            <h1 tabIndex={-1}>{name(route.from)} <span>→</span> {name(route.to)}</h1></div>
          <button className="secondary" onClick={()=>go('route')}>Edit route</button>
        </div>
        <Assessment key={first.leg.id} visible={page==='overview'} first={first} second={second}
          station={name(route.via)} destination={name(route.to)}
          update={(a,b)=>update({route,first:a,second:b})}/>
      </div>}
    </Background>
  </main>
}

function Options({from,to,date,first,choose,toggle,tomorrow}:Omit<Search,'via'> & {
  first?:Leg,choose:(choice:Selection)=>void,toggle?:()=>void,tomorrow?:boolean
}) {
  const path = '/api/trains?'+new URLSearchParams({from:from.code,to:to.code,date})
  const {data,failure,fetchedAt} = useList<Leg>(path)
  const [limit,show] = useState(6)
  const now = Date.now()
  const available = data?.filter(leg=>selectable(leg,now,first))
  return <article className="options panel">
    <section className="bar option-head"><div><h3>{name(from)} → {name(to)}</h3>
      <p>{day(Date.parse(date))} · Scheduled times</p></div>
      {toggle && <button className="secondary" onClick={toggle}><CalendarDays/>{tomorrow?'Arrival day':'Next day'}</button>}
    </section>
    {failure || (!available ? <section role="status">Finding services…</section> :
      !available.length ? <section>No direct trains available. Try another date or interchange.</section> :
      available.slice(0,limit).map(leg=><button key={leg.id} className="choice"
        onClick={()=>choose({leg,services:data!,path,fetchedAt,observedAt:fetchedAt})}>
        <span className="chip"><TrainFront/>{leg.label}</span>
        <strong>{time(leg.departure.scheduled)}</strong><span className="rail"></span>
        <strong>{time(leg.arrival.scheduled)}{localDate(leg.departure.scheduled)!==localDate(leg.arrival.scheduled) && <sup>+1</sup>}</strong>
        <span className="hint">{first ? transfer(first,leg)+' to change' :
          leg.departure.actual!=null?'In progress':'Track '+(leg.departure.plannedTrack||'unknown')}</span>
        <ChevronRight/>
      </button>))}
    {available && limit<available.length && <button className="more" onClick={()=>show(limit+10)}>Show later trains</button>}
  </article>
}
