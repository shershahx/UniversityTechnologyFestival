import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useFestival } from '../data/AppContext'
import { eventState } from '../data/rules'
import { EmptyState, EntryStatusTag, Field, FormError, PageHeading, RestrictionPanel } from '../components/UI'

function TeamCard({ team }) {
  const { data, user, inviteToTeam, revokeInvitation, leaveTeam, transferCaptaincy, enterTeam, say } = useFestival()
  const [email, setEmail] = useState('')
  const [transferTo, setTransferTo] = useState('')
  const [error, setError] = useState('')
  const event = data.events.find((item) => item.id === team.eventId)
  const registrationOpen = event && eventState(event, data.festival.clock) === 'Open'
  const isCaptain = team.captainId === user.id
  const canChange = registrationOpen && !team.locked

  async function run(action, message) {
    try { await action(); setError(''); say(message) }
    catch (reason) { setError(reason.message) }
  }

  return <article className="team-card">
    <div className="team-card-top">
      <span className="event-code">{team.eventCode}</span>
      <EntryStatusTag status={team.registrationStatus} />
    </div>
    <h3>{team.name}</h3>
    <p className="team-meta">
      {event ? <Link className="text-link" to={`/events/${event.code}`}>{event.title}</Link> : team.eventCode}
      {' · '}Captain: {team.captainName}{isCaptain ? ' (you)' : ''}
      {team.locked ? ' · Roster locked' : ''}
    </p>
    <div className="team-section">
      <h4>Accepted roster ({team.members.length} of 5)</h4>
      <ul className="roster-list">
        {team.members.map((member) => <li key={member.userId}>
          <span>{member.name}{member.userId === team.captainId ? ' · Captain' : ''}</span>
          <small>{member.email}</small>
        </li>)}
      </ul>
    </div>
    <div className="team-section">
      <h4>Outstanding invitations</h4>
      {team.outstandingInvitations.length ? <ul className="roster-list">
        {team.outstandingInvitations.map((invitation) => <li key={invitation.id}>
          <span>{invitation.recipientName}</span>
          <small>{invitation.recipientEmail}</small>
          {isCaptain && <button className="button button-quiet button-small" type="button"
            onClick={() => run(() => revokeInvitation(invitation.id), 'Invitation revoked.')}>Revoke</button>}
        </li>)}
      </ul> : <p className="subtle-note">No outstanding invitations.</p>}
    </div>
    <FormError>{error}</FormError>
    {canChange && isCaptain && <form className="inline-form" onSubmit={(submitEvent) => {
      submitEvent.preventDefault()
      run(async () => { await inviteToTeam(team.id, email); setEmail('') }, 'Invitation sent.')
    }}>
      <Field label="Invite by email" name={`invite-${team.id}`} type="email" value={email}
        onChange={(changeEvent) => setEmail(changeEvent.target.value)} required
        placeholder="participant@university.edu" />
      <button className="button button-outline" type="submit">Invite</button>
    </form>}
    <div className="team-actions">
      {canChange && isCaptain && team.registrationStatus === 'not-entered' &&
        <button className="button button-rust" type="button"
          onClick={() => run(() => enterTeam(team.id), `Team ${team.name} entered in ${team.eventCode}.`)}>
          Enter Team
        </button>}
      {canChange && isCaptain && team.members.length > 1 && <>
        <label className="field transfer-field" htmlFor={`transfer-${team.id}`}>
          <span className="field-label">Transfer captaincy</span>
          <select id={`transfer-${team.id}`} value={transferTo}
            onChange={(changeEvent) => setTransferTo(changeEvent.target.value)}>
            <option value="">Choose a member</option>
            {team.members.filter((member) => member.userId !== user.id).map((member) =>
              <option key={member.userId} value={member.userId}>{member.name}</option>)}
          </select>
        </label>
        <button className="button button-outline" type="button" disabled={!transferTo}
          onClick={() => run(() => transferCaptaincy(team.id, transferTo), 'Captaincy transferred.')}>
          Transfer
        </button>
      </>}
      {canChange && !isCaptain &&
        <button className="button button-quiet" type="button"
          onClick={() => run(() => leaveTeam(team.id), `You left team ${team.name}.`)}>
          Leave Team
        </button>}
      {canChange && isCaptain && team.members.length === 1 &&
        <p className="subtle-note">Invite at least two more accepted members before entering. A team entry submits 3 to 5 members together.</p>}
    </div>
  </article>
}

export default function MyTeams() {
  const { data, user } = useFestival()
  if (!user || user.role !== 'Participant') {
    return <><PageHeading eyebrow="Participant space" title="My Teams" />
      <RestrictionPanel>Sign in with a participant account to see your teams.</RestrictionPanel></>
  }
  return <>
    <PageHeading eyebrow="Participant space" title="My Teams"
      description="Your competition teams, identified by competition code, with the captain, accepted roster, outstanding invitations and registration status." />
    {data.teams.length
      ? <div className="team-grid">{data.teams.map((team) => <TeamCard key={team.id} team={team} />)}</div>
      : <EmptyState title="No teams yet"
          detail="Open a competition while registration is open to form a named team, or accept an invitation." />}
  </>
}
