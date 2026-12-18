import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useFestival } from '../data/AppContext'
import { eventState, formatDateTime, formatPKR } from '../data/rules'
import { FormError, PageHeading, RestrictionPanel, StateTag } from '../components/UI'

export default function EventDetails() {
  const { code } = useParams()
  const { data, user, registerForEvent } = useFestival()
  const [message, setMessage] = useState('')
  const event = data.events.find((item) => item.code === code)
  const canView = event?.published || (event && user && (user.role === 'Admin' || (user.role === 'Organizer' && event.ownerId === user.id)))
  if (!event || !canView) return <><PageHeading eyebrow="The programme" title="Event Details" /><RestrictionPanel title="This event is not available">This event may be a private draft or the event code may be incorrect. Public event records are available from the Events catalogue.</RestrictionPanel></>
  const organizer = data.users.find((item) => item.id === event.ownerId)
  const participantRegistered = data.registrations.some((item) => item.userId === user?.id && item.eventId === event.id)
  const registrationState = eventState(event, data.festival.clock)
  async function register() {
    try { await registerForEvent(event.id); setMessage('Registration confirmed for this event.') }
    catch (error) { setMessage(error.message) }
  }
  return <>
    <Link className="back-link" to="/events">← Back to Events</Link>
    <PageHeading eyebrow={`Event ${event.code}`} title="Event Details" description={event.title} action={<StateTag event={event} clock={data.festival.clock} />} />
    <div className="detail-layout"><article className="detail-main"><span className="format-label">{event.format}</span><h2>{event.title}</h2><p className="detail-description">{event.description}</p><div className="detail-actions">{user?.role === 'Participant' && registrationState === 'Open' && <button className="button button-rust" type="button" onClick={register}>{participantRegistered ? 'Registered' : 'Register'}</button>}{participantRegistered && <span className="registered-note">Your registration is confirmed.</span>}<FormError>{message && !message.includes('confirmed') ? message : ''}</FormError></div></article>
      <aside className="detail-facts"><p className="eyebrow">Event information</p><dl><div><dt>Event code</dt><dd>{event.code}</dd></div><div><dt>Organizer</dt><dd>{organizer?.name || 'Festival team'}</dd></div><div><dt>Entry fee</dt><dd>{formatPKR(event.fee)}</dd></div><div><dt>Capacity</dt><dd>{event.capacity} entries</dd></div><div><dt>Registration opens</dt><dd>{formatDateTime(event.opening)}</dd></div><div><dt>Registration closes</dt><dd>{formatDateTime(event.closing)}</dd></div><div><dt>Current registration state</dt><dd><StateTag event={event} clock={data.festival.clock} /></dd></div></dl></aside>
    </div>
  </>
}
