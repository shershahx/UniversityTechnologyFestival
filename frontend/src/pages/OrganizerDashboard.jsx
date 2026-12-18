import { Link } from 'react-router-dom'
import { useFestival } from '../data/AppContext'
import { eventState } from '../data/rules'
import { FestivalClock, PageHeading, RestrictionPanel } from '../components/UI'

export default function OrganizerDashboard() {
  const { data, user } = useFestival()
  if (!user || user.role !== 'Organizer') return <><PageHeading eyebrow="Organizer space" title="Organizer Dashboard" /><RestrictionPanel>Sign in with an organizer account to manage your event programme.</RestrictionPanel></>
  const owned = data.events.filter((event) => event.ownerId === user.id)
  const counts = { Draft: owned.filter((event) => !event.published).length, Open: owned.filter((event) => eventState(event, data.festival.clock) === 'Open').length, Closed: owned.filter((event) => eventState(event, data.festival.clock) === 'Closed').length, Upcoming: owned.filter((event) => eventState(event, data.festival.clock) === 'Upcoming').length }
  return <><PageHeading eyebrow="Organizer space" title="Organizer Dashboard" description={`Manage your programme, ${user.name.split(' ')[0]}. Changes to published events follow the festival rules.`} action={<Link className="button button-rust" to="/manage-events?new=1">Create Event</Link>} />
    <FestivalClock clock={data.festival.clock} />
    <div className="state-counts">{Object.entries(counts).map(([state, count]) => <div className={`state-count state-count-${state.toLowerCase()}`} key={state}><span>{state}</span><strong>{count.toString().padStart(2, '0')}</strong></div>)}</div>
    <section className="section-block organizer-quick"><div className="section-heading"><div><p className="eyebrow">Your programme</p><h2>Event management</h2></div><Link to="/manage-events" className="text-link">Manage Events →</Link></div><div className="info-callout"><span className="callout-marker">P20</span><p>Workshops with the same entry fee share a limit of two simultaneous published registration windows. A rejected change leaves your existing record unchanged.</p></div><div className="owner-event-list">{owned.slice(0, 4).map((event) => <Link className="owner-event-row" to={`/manage-events?edit=${event.code}`} key={event.id}><span className="event-code">{event.code}</span><strong>{event.title}</strong><span>{event.published ? eventState(event, data.festival.clock) : 'Draft'}</span><span aria-hidden="true">→</span></Link>)}</div></section>
  </>
}
