import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useFestival } from '../data/AppContext'
import { eventState, formatDateTime } from '../data/rules'
import { Field, FormError, PageHeading, RestrictionPanel } from '../components/UI'

export default function AdminDashboard() {
  const { data, user, saveFestival, advanceClock, cancelEvent, say } = useFestival()
  const [festival, setFestival] = useState({ title: data.festival.title, firstDate: data.festival.firstDate })
  const [clock, setClock] = useState(data.festival.clock)
  const [error, setError] = useState('')
  if (!user || user.role !== 'Admin') return <><PageHeading eyebrow="Festival control" title="Admin Dashboard" /><RestrictionPanel>Administrator access is required to configure the festival.</RestrictionPanel></>
  const published = data.events.filter((event) => event.published)
  const counts = { Cancelled: published.filter((event) => eventState(event, data.festival.clock) === 'Cancelled').length, Upcoming: published.filter((event) => eventState(event, data.festival.clock) === 'Upcoming').length, Open: published.filter((event) => eventState(event, data.festival.clock) === 'Open').length, Closed: published.filter((event) => eventState(event, data.festival.clock) === 'Closed').length, Draft: data.events.filter((event) => !event.published).length }
  const roles = ['Participant', 'Organizer', 'Judge', 'Admin']
  async function saveSettings(event) {
    event.preventDefault()
    try { await saveFestival(festival); setError(''); say('Festival settings saved.') }
    catch (reason) { setError(reason.message) }
  }
  async function advance(event) {
    event.preventDefault()
    try { await advanceClock(clock); setError(''); say(`Festival clock advanced to ${formatDateTime(clock)}.`) }
    catch (reason) { setError(reason.message) }
  }
  return <><PageHeading eyebrow="Festival control" title="Admin Dashboard" description="Configure the festival calendar, manage its stored clock and review totals across the programme." action={<Link className="button button-outline" to="/users">Users</Link>} />
    <div className="stat-strip role-stats">{roles.map((role) => <div key={role}><span>{role} accounts</span><strong>{data.users.filter((item) => item.role === role).length}</strong></div>)}</div>
    <section className="section-block"><div className="section-heading"><div><p className="eyebrow">Festival-wide totals</p><h2>Events by state</h2></div><span className="subtle-note">{published.length} published · {counts.Draft} drafts</span></div><div className="state-counts admin-state-counts">{Object.entries(counts).map(([state, count]) => <div className={`state-count state-count-${state.toLowerCase()}`} key={state}><span>{state}</span><strong>{count.toString().padStart(2, '0')}</strong></div>)}</div></section>
    <div className="admin-controls"><section className="form-card"><div className="form-card-heading"><div><p className="eyebrow">Festival configuration</p><h2>Calendar</h2></div><span className="lock-status">{data.festival.datesLocked ? 'Dates locked' : 'Dates editable'}</span></div><form className="form-stack" onSubmit={saveSettings}><Field label="Festival title" name="festival-title" value={festival.title} onChange={(event) => setFestival({ ...festival, title: event.target.value })} required /><Field label="First festival date" name="festival-first-date" type="date" value={festival.firstDate} onChange={(event) => setFestival({ ...festival, firstDate: event.target.value })} required disabled={data.festival.datesLocked} hint="The festival spans three consecutive calendar days."/><p className="form-hint">Pakistan Standard Time · UTC+05:00</p><button className="button button-rust" type="submit">Save</button></form></section>
      <section className="form-card clock-card"><div className="form-card-heading"><div><p className="eyebrow">Stored festival time</p><h2>Festival clock</h2></div><span className="clock-live">Current</span></div><div className="clock-display">{formatDateTime(data.festival.clock)}</div><form className="form-stack" onSubmit={advance}><Field label="New festival date and time" name="new-clock" type="datetime-local" value={clock} onChange={(event) => setClock(event.target.value)} required min={data.festival.clock} /><p className="form-hint">Clock advances only when you save a later time. Event states update immediately.</p><FormError>{error}</FormError><button className="button button-dark" type="submit">Advance Clock</button></form></section></div>
    {error && <p className="admin-error form-error" role="alert">{error}</p>}
    <section className="section-block"><div className="section-heading"><div><p className="eyebrow">Published events</p><h2>Cancel an event</h2></div></div>
      <p className="subtle-note">Cancellation is possible until attendance opens. It releases the venue, judges and active entries, ends pending invitations, preserves the public cancellation record and makes every verified payment fully refundable. A cancelled event cannot be reopened.</p>
      <div className="record-list">{published.map((event) => <article className="record-row" key={event.id}>
        <div className="record-main">
          <span className="event-code">{event.code}</span>
          <strong>{event.title}</strong>
          <small>{event.format} · {event.cancelledAt ? 'Cancelled' : event.allocation ? `${event.allocation.day} ${event.allocation.start}-${event.allocation.end} at ${event.allocation.venueCode}` : 'Unscheduled'}</small>
        </div>
        {!event.cancelledAt && !event.attendanceOpenedAt && <div className="record-actions">
          <button className="button button-quiet button-small" type="button" onClick={async () => {
            try { await cancelEvent(event.code); setError(''); say(`${event.code} cancelled.`) }
            catch (reason) { setError(reason.message) }
          }}>Cancel event</button>
        </div>}
      </article>)}</div>
    </section>
  </>
}
