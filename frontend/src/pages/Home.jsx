import { Link } from 'react-router-dom'
import { useFestival } from '../data/AppContext'
import { eventState, formatDateTime } from '../data/rules'
import { EventCard } from '../components/UI'

function festivalDateRange(firstDate) {
  const first = new Date(`${firstDate}T12:00:00`)
  const last = new Date(first)
  last.setDate(last.getDate() + 2)
  const firstMonth = first.toLocaleDateString('en-PK', { month: 'long' })
  const lastMonth = last.toLocaleDateString('en-PK', { month: 'long' })
  const firstYear = first.getFullYear()
  const lastYear = last.getFullYear()
  if (firstMonth === lastMonth && firstYear === lastYear) return `${first.getDate()}–${last.getDate()} ${lastMonth} ${lastYear}`
  if (firstYear === lastYear) return `${first.getDate()} ${firstMonth}–${last.getDate()} ${lastMonth} ${lastYear}`
  return `${first.getDate()} ${firstMonth} ${firstYear}–${last.getDate()} ${lastMonth} ${lastYear}`
}

export default function Home() {
  const { data } = useFestival()
  const published = data.events.filter((event) => event.published)
  const deadlines = published.filter((event) => event.closing > data.festival.clock).sort((a, b) => a.closing.localeCompare(b.closing) || a.code.localeCompare(b.code)).slice(0, 3)
  const openCount = published.filter((event) => eventState(event, data.festival.clock) === 'Open').length
  return <>
    <section className="home-intro">
      <div className="home-copy"><p className="eyebrow">{data.festival.profileId} / Three days of discovery</p><h1>{data.festival.title}</h1><p className="home-lede">A meeting place for new ideas, practical learning and the people building what comes next.</p><div className="home-actions"><Link className="button button-rust" to="/events">Browse Events <span aria-hidden="true">→</span></Link><Link className="button button-outline" to="/register">Register</Link><Link className="text-link signin-link" to="/sign-in">Sign In</Link></div></div>
      <aside className="festival-panel"><span className="panel-label">Festival dates</span><strong>{festivalDateRange(data.festival.firstDate)}</strong><div className="panel-divider"/><span className="panel-label">Festival time · Pakistan</span><strong className="clock-value">{formatDateTime(data.festival.clock)}</strong><div className="panel-stats"><div><strong>{published.length.toString().padStart(2, '0')}</strong><span>Published events</span></div><div><strong>{openCount.toString().padStart(2, '0')}</strong><span>Open now</span></div></div></aside>
    </section>
    <section className="section-block deadline-section"><div className="section-heading"><div><p className="eyebrow">Plan your visit</p><h2>Next registration deadlines</h2></div><Link to="/events" className="text-link">All events <span aria-hidden="true">→</span></Link></div>
      {deadlines.length ? <div className="deadline-list">{deadlines.map((event, index) => <Link to={`/events/${event.code}`} className="deadline-row" key={event.id}><span className="deadline-index">0{index + 1}</span><span className="deadline-title"><strong>{event.title}</strong><small>{event.code} · {event.format} · {eventState(event, data.festival.clock)}</small></span><span className="deadline-time">{formatDateTime(event.closing)}</span><span className="deadline-arrow" aria-hidden="true">↗</span></Link>)}</div> : <div className="empty-state"><h3>No upcoming deadlines</h3><p>There are no published registration windows ahead of the festival clock.</p></div>}
    </section>
    <section className="section-block featured-section"><div className="section-heading"><div><p className="eyebrow">From the programme</p><h2>Find your next idea</h2></div><Link to="/events" className="text-link">Browse the programme <span aria-hidden="true">→</span></Link></div><div className="event-grid">{published.slice(0, 3).map((event) => <EventCard key={event.id} event={event} clock={data.festival.clock} />)}</div></section>
  </>
}
