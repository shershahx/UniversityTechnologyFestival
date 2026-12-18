import { Link } from 'react-router-dom'
import { useFestival } from '../data/AppContext'
import { eventState, formatInstant } from '../data/rules'
import { EmptyState, EntryStatusTag, EventCard, FestivalClock, PageHeading, RestrictionPanel } from '../components/UI'

export default function ParticipantDashboard() {
  const { data, user } = useFestival()
  if (!user || user.role !== 'Participant') return <><PageHeading eyebrow="Your festival" title="Participant Dashboard" /><RestrictionPanel>Sign in with a participant account to view open events and your details.</RestrictionPanel></>
  const openEvents = data.events.filter((event) => event.published && eventState(event, data.festival.clock) === 'Open')
  const confirmations = data.entries.filter((entry) => entry.status === 'confirmed')
  const waiting = data.entries.filter((entry) => entry.status === 'waiting')
  return <><PageHeading eyebrow="Participant space" title="Participant Dashboard" description={`Welcome, ${user.name}. Registration windows, your confirmations and remaining allowance are gathered here.`} action={<Link className="button button-outline" to="/my-profile">My Profile</Link>} />
    <FestivalClock clock={data.festival.clock} />
    <div className="stat-strip">
      <div><span>Open events</span><strong>{openEvents.length}</strong></div>
      <div><span>Confirmed entries</span><strong>{data.allowance.confirmedCount} / {data.allowance.allowanceLimit}</strong></div>
      <div><span>Remaining allowance</span><strong>{data.allowance.remainingAllowance}</strong></div>
    </div>
    <section className="section-block"><div className="section-heading"><div><p className="eyebrow">Registration is open</p><h2>Open events</h2></div><Link className="text-link" to="/events">See all events →</Link></div>{openEvents.length ? <div className="event-grid">{openEvents.map((event) => <EventCard key={event.id} event={event} clock={data.festival.clock} compact />)}</div> : <EmptyState title="No open events right now" detail="Check the programme for upcoming registration windows." />}</section>
    <section className="section-block"><div className="section-heading"><div><p className="eyebrow">Your places</p><h2>My confirmations</h2></div><Link className="text-link" to="/my-entries">My Entries →</Link></div>
      {confirmations.length ? <div className="record-list">{confirmations.map((entry) => <article className="record-row" key={entry.id}>
        <div className="record-main">
          <span className="event-code">{entry.eventCode}</span>
          <strong>{entry.format === 'Competition' ? `Team ${entry.teamName}` : 'Workshop entry'}</strong>
          <small>Confirmed {formatInstant(entry.confirmedAt)} · Entry ID {entry.id}</small>
        </div>
        <EntryStatusTag status={entry.status} />
      </article>)}</div> : <EmptyState title="Nothing confirmed yet" detail="Confirmed workshop and team entries will appear here." />}
      {waiting.length > 0 && <p className="subtle-note">
        Waiting list: {waiting.map((entry) => entry.eventCode).join(', ')}. Waiting consumes no allowance.
      </p>}
    </section>
  </>
}
