import { Link } from 'react-router-dom'
import { useFestival } from '../data/AppContext'
import { eventState } from '../data/rules'
import { EmptyState, EventCard, FestivalClock, PageHeading, RestrictionPanel } from '../components/UI'

export default function ParticipantDashboard() {
  const { data, user } = useFestival()
  if (!user || user.role !== 'Participant') return <><PageHeading eyebrow="Your festival" title="Participant Dashboard" /><RestrictionPanel>Sign in with a participant account to view open events and your details.</RestrictionPanel></>
  const openEvents = data.events.filter((event) => event.published && eventState(event, data.festival.clock) === 'Open')
  const registrations = data.registrations.filter((item) => item.userId === user.id).map((item) => data.events.find((event) => event.id === item.eventId)).filter(Boolean)
  return <><PageHeading eyebrow="Participant space" title="Participant Dashboard" description={`Welcome, ${user.name}. Registration windows and your saved places are gathered here.`} action={<Link className="button button-outline" to="/my-profile">My Profile</Link>} />
    <FestivalClock clock={data.festival.clock} />
    <div className="stat-strip"><div><span>Open events</span><strong>{openEvents.length}</strong></div><div><span>Your registrations</span><strong>{registrations.length}</strong></div><div><span>Academic division</span><strong>{user.division || '—'}</strong></div></div>
    <section className="section-block"><div className="section-heading"><div><p className="eyebrow">Registration is open</p><h2>Open events</h2></div><Link className="text-link" to="/events">See all events →</Link></div>{openEvents.length ? <div className="event-grid">{openEvents.map((event) => <EventCard key={event.id} event={event} clock={data.festival.clock} compact />)}</div> : <EmptyState title="No open events right now" detail="Check the programme for upcoming registration windows." />}</section>
    <section className="section-block"><div className="section-heading"><div><p className="eyebrow">Your places</p><h2>My registrations</h2></div></div>{registrations.length ? <div className="event-grid">{registrations.map((event) => <EventCard key={event.id} event={event} clock={data.festival.clock} compact />)}</div> : <EmptyState title="Nothing booked yet" detail="When you register for an open event, it will appear here." />}</section>
  </>
}
