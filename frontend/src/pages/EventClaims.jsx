import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useFestival } from '../data/AppContext'
import { formatInstant } from '../data/rules'
import { EmptyState, EntryStatusTag, Field, FormError, PageHeading, RestrictionPanel } from '../components/UI'

function ClaimRow({ claim, event, onWithdrawn }) {
  const { data, withdrawEntry, say } = useFestival()
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const canWithdraw = data.festival.clock < event.closing
  async function withdraw(submitEvent) {
    submitEvent.preventDefault()
    try {
      await withdrawEntry(claim.id, reason)
      setError('')
      say(`Entry withdrawn from ${claim.eventCode}.`)
      onWithdrawn()
    } catch (failure) { setError(failure.message) }
  }
  return <article className="record-row entry-row">
    <div className="record-main">
      <span className="event-code">
        {claim.status === 'waiting' ? `Queue ${claim.queuePosition}` : `Claim ${claim.claimOrder}`}
      </span>
      <strong>{claim.format === 'Competition' ? `Team ${claim.teamName}` : claim.captainName}</strong>
      <small>Entry ID {claim.id} · Division {claim.division} · Captain {claim.captainName}</small>
      <small>Roster: {claim.roster.map((member) => member.name).join(', ')}</small>
      <small>
        Submitted {formatInstant(claim.submittedAt)}
        {claim.confirmedAt ? ` · Confirmed ${formatInstant(claim.confirmedAt)}` : ''}
      </small>
      {claim.blockingMembers.length > 0 &&
        <small className="blocking-note">
          Blocked by allowance limit: {claim.blockingMembers.map((member) => member.name).join(', ')}
        </small>}
      <FormError>{error}</FormError>
      {canWithdraw && <form className="inline-form" onSubmit={withdraw}>
        <Field label="Withdrawal reason" name={`reason-${claim.id}`} value={reason}
          onChange={(changeEvent) => setReason(changeEvent.target.value)} required
          placeholder="Reason required for owner withdrawal" />
        <button className="button button-quiet" type="submit">Withdraw Entry</button>
      </form>}
    </div>
    <EntryStatusTag status={claim.status} />
  </article>
}

export default function EventClaims() {
  const { code } = useParams()
  const { data, user, loadClaims } = useFestival()
  const [claimsData, setClaimsData] = useState(null)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)

  const refresh = useCallback(() => setVersion((value) => value + 1), [])

  useEffect(() => {
    if (!user || user.role !== 'Organizer') return undefined
    let active = true
    loadClaims(code)
      .then((result) => { if (active) { setClaimsData(result); setError('') } })
      .catch((failure) => { if (active) setError(failure.message) })
    return () => { active = false }
  }, [code, loadClaims, user, version, data])

  if (!user || user.role !== 'Organizer') {
    return <><PageHeading eyebrow="Organizer space" title="Event Claims" />
      <RestrictionPanel>Sign in with an organizer account to inspect your event claims.</RestrictionPanel></>
  }
  if (error) {
    return <><PageHeading eyebrow="Organizer space" title="Event Claims" />
      <RestrictionPanel title="Claims not available">{error}</RestrictionPanel></>
  }
  if (!claimsData) {
    return <><PageHeading eyebrow="Organizer space" title="Event Claims" />
      <p className="subtle-note">Loading claims…</p></>
  }

  const { event, capacity, occupancy, vacancies, queueSize, claims } = claimsData
  return <>
    <Link className="back-link" to="/manage-events">← Back to Manage Events</Link>
    <PageHeading eyebrow={`Event ${event.code}`} title="Event Claims"
      description={`${event.title} · ${event.format}. Ordered claims, rosters, entry status and blocking members for your event.`} />
    <div className="stat-strip claims-stats">
      <div><span>Capacity</span><strong>{capacity}</strong></div>
      <div><span>Occupancy</span><strong>{occupancy}</strong></div>
      <div><span>Vacancies</span><strong>{vacancies}</strong></div>
      <div><span>Queue size</span><strong>{queueSize}</strong></div>
    </div>
    {claims.length
      ? <div className="record-list">{claims.map((claim) =>
          <ClaimRow key={claim.id} claim={claim} event={event} onWithdrawn={refresh} />)}</div>
      : <EmptyState title="No claims yet" detail="Confirmed and waiting entries for this event will appear here in claim order." />}
  </>
}
