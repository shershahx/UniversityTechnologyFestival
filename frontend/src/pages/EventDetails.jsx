import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useFestival } from '../data/AppContext'
import { eventState, formatDateTime, formatPKR } from '../data/rules'
import { EntryStatusTag, Field, FormError, PageHeading, RestrictionPanel, StateTag } from '../components/UI'

export default function EventDetails() {
  const { code } = useParams()
  const { data, user, requestWorkshopEntry, formTeam, withdrawEntry, say } = useFestival()
  const [message, setMessage] = useState('')
  const [teamName, setTeamName] = useState('')
  const event = data.events.find((item) => item.code === code)
  const canView = event?.published || (event && user && (user.role === 'Admin' || (user.role === 'Organizer' && event.ownerId === user.id)))
  if (!event || !canView) return <><PageHeading eyebrow="The programme" title="Event Details" /><RestrictionPanel title="This event is not available">This event may be a private draft or the event code may be incorrect. Public event records are available from the Events catalogue.</RestrictionPanel></>
  const organizer = data.users.find((item) => item.id === event.ownerId)
  const registrationState = eventState(event, data.festival.clock)
  const isParticipant = user?.role === 'Participant'
  const myEntry = isParticipant
    ? data.entries.find((entry) => entry.eventId === event.id && ['confirmed', 'waiting'].includes(entry.status))
    : null
  const myTeam = isParticipant && event.format === 'Competition'
    ? data.teams.find((team) => team.eventId === event.id)
    : null

  async function run(action, successMessage) {
    try { await action(); setMessage(''); say(successMessage) }
    catch (error) { setMessage(error.message) }
  }

  return <>
    <Link className="back-link" to="/events">← Back to Events</Link>
    <PageHeading eyebrow={`Event ${event.code}`} title="Event Details" description={event.title} action={<StateTag event={event} clock={data.festival.clock} />} />
    <div className="detail-layout"><article className="detail-main"><span className="format-label">{event.format}</span><h2>{event.title}</h2><p className="detail-description">{event.description}</p>
      <div className="detail-actions">
        {isParticipant && myEntry && <p className="entry-status-line">
          Your status: <EntryStatusTag status={myEntry.status} />
          {myEntry.format === 'Competition' ? ` · Team ${myEntry.teamName}` : ''}
          {' '}<Link className="text-link" to="/my-entries">My Entries</Link>
        </p>}
        {isParticipant && registrationState === 'Open' && event.format === 'Workshop' && !myEntry &&
          <button className="button button-rust" type="button"
            onClick={() => run(() => requestWorkshopEntry(event.id),
              event.vacancies > 0 ? `Entry requested for ${event.code}.` : `You joined the waiting list for ${event.code}.`)}>
            {event.vacancies > 0 ? 'Request a Place' : 'Join Waiting List'}
          </button>}
        {isParticipant && registrationState === 'Open' && myEntry && myEntry.captainId === user.id &&
          <button className="button button-quiet" type="button"
            onClick={() => run(() => withdrawEntry(myEntry.id), `Entry withdrawn from ${event.code}.`)}>
            Withdraw Entry
          </button>}
        {isParticipant && event.format === 'Competition' && myTeam && <p className="entry-status-line">
          Your team: <strong>{myTeam.name}</strong> · Captain {myTeam.captainName} · {myTeam.members.length} accepted members
          {' '}<Link className="text-link" to="/my-teams">Manage in My Teams</Link>
        </p>}
        {isParticipant && registrationState === 'Open' && event.format === 'Competition' && !myTeam &&
          <form className="inline-form" onSubmit={(submitEvent) => {
            submitEvent.preventDefault()
            run(async () => { await formTeam(event.code, teamName); setTeamName('') }, `Team formed for ${event.code}.`)
          }}>
            <Field label="Team name" name="team-name" value={teamName}
              onChange={(changeEvent) => setTeamName(changeEvent.target.value)} required
              placeholder="Name your team" />
            <button className="button button-rust" type="submit">Form Team</button>
          </form>}
        {isParticipant && <p className="subtle-note">
          Confirmed entries: {data.allowance.confirmedCount} of {data.allowance.allowanceLimit}
          {' · '}Remaining allowance: {data.allowance.remainingAllowance}
        </p>}
        <FormError>{message}</FormError>
      </div></article>
      <aside className="detail-facts"><p className="eyebrow">Event information</p><dl>
        <div><dt>Event code</dt><dd>{event.code}</dd></div>
        <div><dt>Organizer</dt><dd>{organizer?.name || 'Festival team'}</dd></div>
        <div><dt>Entry fee</dt><dd>{formatPKR(event.fee)}</dd></div>
        <div><dt>Capacity</dt><dd>{event.capacity} entries</dd></div>
        <div><dt>Occupancy</dt><dd>{event.occupancy ?? 0} confirmed</dd></div>
        <div><dt>Vacancies</dt><dd>{event.vacancies ?? event.capacity}</dd></div>
        <div><dt>Queue size</dt><dd>{event.queueSize ?? 0} waiting</dd></div>
        <div><dt>Registration opens</dt><dd>{formatDateTime(event.opening)}</dd></div>
        <div><dt>Registration closes</dt><dd>{formatDateTime(event.closing)}</dd></div>
        <div><dt>Current registration state</dt><dd><StateTag event={event} clock={data.festival.clock} /></dd></div>
        <div><dt>Session</dt><dd>{event.cancelledAt
          ? 'Cancelled'
          : event.allocation
            ? `${event.allocation.day} · ${event.allocation.start}-${event.allocation.end} · Venue ${event.allocation.venueCode}`
            : 'Unscheduled — awaiting allocation'}</dd></div>
        {event.format === 'Competition' && <div><dt>Results</dt><dd>
          <Link to={`/results/${event.code}`}>View published results</Link>
        </dd></div>}
      </dl></aside>
    </div>
  </>
}
