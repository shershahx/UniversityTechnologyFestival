import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useFestival } from '../data/AppContext'
import { EmptyState, FormError, PageHeading, SelectField } from '../components/UI'

function SessionRow({ session }) {
  return <article className="record-row">
    <div className="record-main">
      <span className="event-code">{session.code}</span>
      <strong><Link to={`/events/${session.code}`}>{session.title}</Link></strong>
      <small>{session.format} · {session.allocation.day} · {session.allocation.start}-{session.allocation.end} · Venue {session.allocation.venueCode}</small>
      <small>{session.vacancies} places remaining · Queue {session.queueSize}</small>
    </div>
  </article>
}

export default function Program() {
  const { data, loadProgram } = useFestival()
  const [program, setProgram] = useState(null)
  const [day, setDay] = useState('')
  const [venue, setVenue] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    loadProgram()
      .then((result) => { if (!cancelled) setProgram(result) })
      .catch((reason) => { if (!cancelled) setError(reason.message) })
    return () => { cancelled = true }
    // Reload when the underlying data changes (allocation, cancellation).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.events])

  const sessions = (program?.sessions || [])
    .filter((session) => !day || session.allocation.day === day)
    .filter((session) => !venue || session.allocation.venueCode === venue)

  return <>
    <PageHeading eyebrow="Festival programme" title="Program"
      description="Browse the three-day programme by day and venue. Published events awaiting allocation remain open for registration as unscheduled." />
    <FormError>{error}</FormError>
    <div className="filter-bar">
      <SelectField label="Day" name="program-day" value={day}
        onChange={(event) => setDay(event.target.value)}
        options={[{ value: '', label: 'All days' },
          ...(program?.days || []).map((item) => ({ value: item, label: item }))]} />
      <SelectField label="Venue" name="program-venue" value={venue}
        onChange={(event) => setVenue(event.target.value)}
        options={[{ value: '', label: 'All venues' },
          ...(data.venues || []).map((item) => ({ value: item.code, label: `${item.code} — ${item.name}` }))]} />
    </div>
    <section className="section-block">
      <div className="section-heading"><div><p className="eyebrow">Scheduled sessions</p><h2>Sessions</h2></div></div>
      {sessions.length
        ? <div className="record-list">{sessions.map((session) => <SessionRow key={session.code} session={session} />)}</div>
        : <EmptyState title="No sessions scheduled" detail="No sessions match this day and venue yet." />}
    </section>
    <section className="section-block">
      <div className="section-heading"><div><p className="eyebrow">Awaiting allocation</p><h2>Unscheduled</h2></div></div>
      {program?.unscheduled?.length
        ? <div className="record-list">{program.unscheduled.map((session) => <article className="record-row" key={session.code}>
          <div className="record-main">
            <span className="event-code">{session.code}</span>
            <strong><Link to={`/events/${session.code}`}>{session.title}</Link></strong>
            <small>{session.format} · Unscheduled · {session.vacancies} places remaining · Queue {session.queueSize}</small>
          </div>
        </article>)}</div>
        : <EmptyState title="Nothing unscheduled" detail="Every published event has a venue and session." />}
    </section>
    {program?.cancelled?.length > 0 && <section className="section-block">
      <div className="section-heading"><div><p className="eyebrow">Public record</p><h2>Cancelled</h2></div></div>
      <div className="record-list">{program.cancelled.map((session) => <article className="record-row" key={session.code}>
        <div className="record-main">
          <span className="event-code">{session.code}</span>
          <strong><Link to={`/events/${session.code}`}>{session.title}</Link></strong>
          <small>{session.format} · Cancelled</small>
        </div>
      </article>)}</div>
    </section>}
  </>
}
