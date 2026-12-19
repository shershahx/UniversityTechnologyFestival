import { Link } from 'react-router-dom'
import { useFestival } from '../data/AppContext'
import { EmptyState, EntryStatusTag, FestivalClock, PageHeading, RestrictionPanel } from '../components/UI'

function ScheduleRow({ entry, event }) {
  const allocation = event?.allocation
  return <article className="record-row">
    <div className="record-main">
      <span className="event-code">{entry.eventCode}</span>
      <strong><Link to={`/events/${entry.eventCode}`}>{event?.title || entry.eventCode}</Link></strong>
      <small>{entry.format === 'Competition' ? `Team ${entry.teamName}` : 'Individual entry'}</small>
      {allocation
        ? <small>{allocation.day} · {allocation.start}-{allocation.end} · Venue {allocation.venueCode}</small>
        : <small>Unscheduled — awaiting allocation</small>}
    </div>
    <EntryStatusTag status={entry.status} />
  </article>
}

export default function MySchedule() {
  const { data, user } = useFestival()
  if (!user || user.role !== 'Participant') {
    return <><PageHeading eyebrow="Participant space" title="My Schedule" />
      <RestrictionPanel>Sign in with a participant account to see your schedule.</RestrictionPanel></>
  }
  const eventById = new Map(data.events.map((event) => [event.id, event]))
  const confirmed = data.entries.filter((entry) => entry.status === 'confirmed')
  const sessions = confirmed
    .filter((entry) => eventById.get(entry.eventId)?.allocation)
    .sort((a, b) => {
      const left = eventById.get(a.eventId).allocation
      const right = eventById.get(b.eventId).allocation
      return left.day.localeCompare(right.day) || left.start.localeCompare(right.start)
    })
  const unscheduled = confirmed.filter((entry) => !eventById.get(entry.eventId)?.allocation)
  const waiting = data.entries.filter((entry) => entry.status === 'waiting')

  return <>
    <PageHeading eyebrow="Participant space" title="My Schedule"
      description="Your confirmed sessions in time order, with waiting entries and unscheduled commitments shown separately."
      action={<Link className="button button-outline" to="/program">View Program</Link>} />
    <FestivalClock clock={data.festival.clock} />
    <section className="section-block">
      <div className="section-heading"><div><p className="eyebrow">Confirmed</p><h2>Sessions</h2></div></div>
      {sessions.length
        ? <div className="record-list">{sessions.map((entry) => <ScheduleRow key={entry.id} entry={entry} event={eventById.get(entry.eventId)} />)}</div>
        : <EmptyState title="No scheduled sessions" detail="Confirmed sessions appear here once their events are allocated." />}
    </section>
    <section className="section-block">
      <div className="section-heading"><div><p className="eyebrow">Awaiting allocation</p><h2>Unscheduled commitments</h2></div></div>
      {unscheduled.length
        ? <div className="record-list">{unscheduled.map((entry) => <ScheduleRow key={entry.id} entry={entry} event={eventById.get(entry.eventId)} />)}</div>
        : <EmptyState title="No unscheduled commitments" detail="Every confirmed entry has a session." />}
    </section>
    <section className="section-block">
      <div className="section-heading"><div><p className="eyebrow">Waiting list</p><h2>Waiting entries</h2></div></div>
      {waiting.length
        ? <div className="record-list">{waiting.map((entry) => <ScheduleRow key={entry.id} entry={entry} event={eventById.get(entry.eventId)} />)}</div>
        : <EmptyState title="No waiting entries" detail="Entries on a waiting list appear here." />}
    </section>
  </>
}
