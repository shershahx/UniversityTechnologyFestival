import { useState } from 'react'
import { useFestival } from '../data/AppContext'
import { formatInstant } from '../data/rules'
import { EmptyState, FormError, PageHeading, RestrictionPanel } from '../components/UI'

const OUTCOME_LABELS = {
  pending: 'Outstanding',
  accepted: 'Accepted',
  declined: 'Declined',
  revoked: 'Revoked',
  expired: 'Expired',
}

function InvitationRow({ invitation, direction }) {
  const { acceptInvitation, declineInvitation, revokeInvitation, say } = useFestival()
  const [error, setError] = useState('')
  async function run(action, message) {
    try { await action(); setError(''); say(message) }
    catch (reason) { setError(reason.message) }
  }
  return <article className="record-row">
    <div className="record-main">
      <span className="event-code">{invitation.eventCode}</span>
      <strong>Team {invitation.teamName}</strong>
      <small>
        {direction === 'received'
          ? `From ${invitation.senderName}`
          : `To ${invitation.recipientName} · ${invitation.recipientEmail}`}
        {' · '}{formatInstant(invitation.createdAt)}
        {invitation.resolvedAt ? ` · ${OUTCOME_LABELS[invitation.status]} ${formatInstant(invitation.resolvedAt)}` : ''}
      </small>
      <FormError>{error}</FormError>
    </div>
    <span className={`state-tag invitation-status-${invitation.status}`}>{OUTCOME_LABELS[invitation.status]}</span>
    {invitation.status === 'pending' && <div className="record-actions">
      {direction === 'received' && <>
        <button className="button button-dark button-small" type="button"
          onClick={() => run(() => acceptInvitation(invitation.id), `You joined team ${invitation.teamName}.`)}>Accept</button>
        <button className="button button-quiet button-small" type="button"
          onClick={() => run(() => declineInvitation(invitation.id), 'Invitation declined.')}>Decline</button>
      </>}
      {direction === 'sent' &&
        <button className="button button-quiet button-small" type="button"
          onClick={() => run(() => revokeInvitation(invitation.id), 'Invitation revoked.')}>Revoke</button>}
    </div>}
  </article>
}

export default function Invitations() {
  const { data, user } = useFestival()
  if (!user || user.role !== 'Participant') {
    return <><PageHeading eyebrow="Participant space" title="Invitations" />
      <RestrictionPanel>Sign in with a participant account to see your invitations.</RestrictionPanel></>
  }
  return <>
    <PageHeading eyebrow="Participant space" title="Invitations"
      description="Team invitations you have received and sent, with their outcomes. An invitation reserves no place." />
    <section className="section-block">
      <div className="section-heading"><div><p className="eyebrow">Received</p><h2>Invitations received</h2></div></div>
      {data.invitationsReceived.length
        ? <div className="record-list">{data.invitationsReceived.map((invitation) =>
            <InvitationRow key={invitation.id} invitation={invitation} direction="received" />)}</div>
        : <EmptyState title="No invitations received" detail="When a captain invites you to a team, it will appear here." />}
    </section>
    <section className="section-block">
      <div className="section-heading"><div><p className="eyebrow">Sent</p><h2>Invitations sent</h2></div></div>
      {data.invitationsSent.length
        ? <div className="record-list">{data.invitationsSent.map((invitation) =>
            <InvitationRow key={invitation.id} invitation={invitation} direction="sent" />)}</div>
        : <EmptyState title="No invitations sent" detail="Invitations you send as a team captain will appear here." />}
    </section>
  </>
}
