import { useEffect, useState } from 'react'
import { useFestival } from '../data/AppContext'
import { formatInstant } from '../data/rules'
import { EmptyState, FormError, PageHeading, RestrictionPanel, SelectField } from '../components/UI'

function AppealRow({ appeal, reload }) {
  const { ruleAppeal, say } = useFestival()
  const [decision, setDecision] = useState('accepted')
  const [reasons, setReasons] = useState('')
  const [certifiedScore, setCertifiedScore] = useState('')
  const [error, setError] = useState('')

  async function rule(event) {
    event.preventDefault()
    try {
      await ruleAppeal(appeal.id, {
        decision,
        reasons,
        certifiedScore: decision === 'accepted' ? Number(certifiedScore) : null,
        rankingVersionReviewed: appeal.currentRankingVersion,
      })
      setError('')
      say(`Appeal ${decision}.`)
      await reload()
    } catch (reason) {
      setError(reason.message)
      await reload()
    }
  }

  return <article className="record-row">
    <div className="record-main">
      <span className="event-code">{appeal.eventCode}</span>
      <strong>Team {appeal.teamName} challenges {appeal.criterion}</strong>
      <small>Submitted {formatInstant(appeal.submittedAt)} · {appeal.status}</small>
      <small>Grounds: {appeal.grounds}</small>
      {appeal.currentAverages && <small>
        Current ranking version {appeal.currentRankingVersion} · Rank {appeal.currentRank}
        {' · '}Design {appeal.currentAverages.design.toFixed(2)}
        {' · '}Execution {appeal.currentAverages.execution.toFixed(2)}
        {' · '}Impact {appeal.currentAverages.impact.toFixed(2)}
        {' · '}Total {appeal.currentTotal.toFixed(2)}
      </small>}
      {appeal.ruling && <small>
        Ruling: {appeal.status} · {appeal.ruling.reasons}
        {appeal.ruling.certifiedScore !== null && appeal.ruling.certifiedScore !== undefined
          ? ` · Certified score ${appeal.ruling.certifiedScore}` : ''}
        {appeal.ruling.resultingPublicationVersion
          ? ` · New ranking version ${appeal.ruling.resultingPublicationVersion}` : ''}
      </small>}
      {appeal.status === 'pending' && <form className="form-stack" onSubmit={rule}>
        <SelectField label="Decision" name={`appeal-decision-${appeal.id}`} value={decision}
          onChange={(event) => setDecision(event.target.value)}
          options={[
            { value: 'accepted', label: 'Accept' },
            { value: 'rejected', label: 'Reject' },
          ]} />
        {decision === 'accepted' && <label className="field">
          <span>Certified whole score (0-100, different from the disputed average)</span>
          <input type="number" min="0" max="100" step="1" value={certifiedScore} required
            onChange={(event) => setCertifiedScore(event.target.value)} />
        </label>}
        <label className="field">
          <span>Reasons</span>
          <textarea value={reasons} onChange={(event) => setReasons(event.target.value)} required rows={3} />
        </label>
        <FormError>{error}</FormError>
        <button className="button button-rust button-small" type="submit">
          Rule on current version {appeal.currentRankingVersion}
        </button>
      </form>}
    </div>
  </article>
}

export default function AdminAppeals() {
  const { data, user, loadAppeals } = useFestival()
  const [status, setStatus] = useState('')
  const [appeals, setAppeals] = useState([])
  const [error, setError] = useState('')

  async function reload() {
    const result = await loadAppeals({ status })
    setAppeals(result.appeals || [])
  }

  useEffect(() => {
    if (!user || user.role !== 'Admin') return undefined
    let cancelled = false
    loadAppeals({ status })
      .then((result) => { if (!cancelled) { setAppeals(result.appeals || []); setError('') } })
      .catch((reason) => { if (!cancelled) setError(reason.message) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, data.events])

  if (!user || user.role !== 'Admin') {
    return <><PageHeading eyebrow="Administrator space" title="Appeals" />
      <RestrictionPanel>Sign in with an administrator account to rule on appeals.</RestrictionPanel></>
  }

  return <>
    <PageHeading eyebrow="Administrator space" title="Appeals"
      description="Rule once per appeal, with reasons. A decision based on a superseded ranking requires a fresh review of the current version." />
    <div className="filter-bar">
      <SelectField label="Status" name="appeal-status" value={status}
        onChange={(event) => setStatus(event.target.value)}
        options={[
          { value: '', label: 'All appeals' },
          { value: 'pending', label: 'Pending' },
          { value: 'accepted', label: 'Accepted' },
          { value: 'rejected', label: 'Rejected' },
        ]} />
    </div>
    <FormError>{error}</FormError>
    {appeals.length
      ? <div className="record-list">{appeals.map((appeal) => <AppealRow
        key={appeal.id} appeal={appeal} reload={reload} />)}</div>
      : <EmptyState title="No appeals" detail="Captain appeals appear here for ruling." />}
  </>
}
