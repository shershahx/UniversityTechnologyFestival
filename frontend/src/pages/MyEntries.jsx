import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useFestival } from '../data/AppContext'
import { formatInstant } from '../data/rules'
import { EmptyState, EntryStatusTag, FestivalClock, FormError, PageHeading, RestrictionPanel } from '../components/UI'
import { StatementBlock } from '../components/Statement'

function EntryRow({ entry }) {
  const { data, user, withdrawEntry, say } = useFestival()
  const [error, setError] = useState('')
  const event = data.events.find((item) => item.id === entry.eventId)
  const active = ['confirmed', 'waiting'].includes(entry.status)
  const canWithdraw = active && entry.captainId === user.id
    && event && data.festival.clock < event.closing
  async function withdraw() {
    try { await withdrawEntry(entry.id); setError(''); say(`Entry withdrawn from ${entry.eventCode}.`) }
    catch (reason) { setError(reason.message) }
  }
  return <article className="record-row entry-row">
    <div className="record-main">
      <span className="event-code">{entry.eventCode}</span>
      <strong>{entry.format === 'Competition' ? `Team ${entry.teamName}` : event?.title || entry.eventCode}</strong>
      <small>Entry ID {entry.id}</small>
      <small>Roster: {entry.roster.map((member) => member.name).join(', ')}</small>
      <small>Captain: {entry.captainName} · Division {entry.division}</small>
      <small>
        Submitted {formatInstant(entry.submittedAt)}
        {entry.confirmedAt ? ` · Confirmed ${formatInstant(entry.confirmedAt)}` : ''}
        {entry.withdrawnAt ? ` · Withdrawn ${formatInstant(entry.withdrawnAt)}` : ''}
        {entry.withdrawalReason ? ` · Reason: ${entry.withdrawalReason}` : ''}
      </small>
      {entry.standing && (entry.standing.qualified
        ? <small>Team qualified for evaluation.</small>
        : <small>{entry.standing.exclusionReason}</small>)}
      <StatementBlock entry={entry} statement={entry.statement}
        canPay={entry.status === 'confirmed' && entry.captainId === user.id} />
      <FormError>{error}</FormError>
    </div>
    <EntryStatusTag status={entry.status} />
    {canWithdraw && <div className="record-actions">
      <button className="button button-quiet button-small" type="button" onClick={withdraw}>Withdraw</button>
    </div>}
  </article>
}

export default function MyEntries() {
  const { data, user } = useFestival()
  if (!user || user.role !== 'Participant') {
    return <><PageHeading eyebrow="Participant space" title="My Entries" />
      <RestrictionPanel>Sign in with a participant account to see your entries.</RestrictionPanel></>
  }
  const confirmations = data.entries.filter((entry) => entry.status === 'confirmed')
  return <>
    <PageHeading eyebrow="Participant space" title="My Entries"
      description="Your confirmations, remaining allowance and full entry history."
      action={<Link className="button button-outline" to="/events">Browse Events</Link>} />
    <FestivalClock clock={data.festival.clock} />
    <div className="stat-strip">
      <div><span>Confirmed entries</span><strong>{data.allowance.confirmedCount}</strong></div>
      <div><span>Remaining allowance</span><strong>{data.allowance.remainingAllowance}</strong></div>
      <div><span>Allowance limit</span><strong>{data.allowance.allowanceLimit}</strong></div>
    </div>
    <section className="section-block">
      <div className="section-heading"><div><p className="eyebrow">Your places</p><h2>Confirmations</h2></div></div>
      {confirmations.length
        ? <div className="record-list">{confirmations.map((entry) => <EntryRow key={entry.id} entry={entry} />)}</div>
        : <EmptyState title="No confirmed entries" detail="Confirmed workshop and team entries will appear here and count toward your allowance." />}
    </section>
    <section className="section-block">
      <div className="section-heading"><div><p className="eyebrow">History</p><h2>Entry history</h2></div></div>
      {data.entries.length
        ? <div className="record-list">{data.entries.map((entry) => <EntryRow key={entry.id} entry={entry} />)}</div>
        : <EmptyState title="No entries yet" detail="Request a workshop place or enter a team in an open competition." />}
    </section>
  </>
}
