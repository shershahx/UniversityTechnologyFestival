import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useFestival } from '../data/AppContext'
import { formatInstant } from '../data/rules'
import { EmptyState, FormError, PageHeading, SelectField } from '../components/UI'

export function RankingTable({ publication, userId }) {
  if (!publication) return null
  return <div className="record-list">
    {publication.rankings.map((row) => <article className="record-row" key={row.entryId}>
      <div className="record-main">
        <span className="event-code">Rank {row.rank}</span>
        <strong>Team {row.teamName}</strong>
        <small>
          Design {row.averages.design.toFixed(2)} · Execution {row.averages.execution.toFixed(2)}
          {' · '}Impact {row.averages.impact.toFixed(2)} · Total {row.total.toFixed(2)}
        </small>
        {userId && row.memberIds?.includes(userId) && <small>Your team</small>}
      </div>
    </article>)}
  </div>
}

export default function Results() {
  const { code } = useParams()
  const { data, user, loadResults, submitAppeal, say } = useFestival()
  const competitions = data.events.filter((event) => event.format === 'Competition' && event.published)
  const [selectedCode, setSelectedCode] = useState(code || '')
  const [version, setVersion] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [criterion, setCriterion] = useState('design')
  const [grounds, setGrounds] = useState('')
  const [appealError, setAppealError] = useState('')

  useEffect(() => {
    if (!selectedCode) return undefined
    let cancelled = false
    loadResults(selectedCode, version || undefined)
      .then((response) => { if (!cancelled) { setResult(response); setError('') } })
      .catch((reason) => { if (!cancelled) setError(reason.message) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCode, version, data.events])

  async function appeal(formEvent) {
    formEvent.preventDefault()
    try {
      await submitAppeal(selectedCode, criterion, grounds)
      setGrounds('')
      setAppealError('')
      say('Appeal submitted.')
    } catch (reason) {
      setAppealError(reason.message)
    }
  }

  const myRow = result?.publication?.rankings.find((row) => row.captainId === user?.id)

  return <>
    <PageHeading eyebrow="Festival results" title="Results"
      description="Select a competition and publication version. Published rankings are public; unpublished evaluations remain private to their authors." />
    <div className="filter-bar">
      <SelectField label="Competition" name="results-competition" value={selectedCode}
        onChange={(event) => { setSelectedCode(event.target.value); setVersion('') }}
        options={[{ value: '', label: 'Select a competition' },
          ...competitions.map((event) => ({ value: event.code, label: `${event.code} — ${event.title}` }))]} />
      {result?.versions?.length > 0 && <SelectField label="Publication version" name="results-version"
        value={version || String(result.publication?.version || '')}
        onChange={(event) => setVersion(event.target.value)}
        options={result.versions.map((item) => ({
          value: String(item.version),
          label: `Version ${item.version} · ${formatInstant(item.publishedAt)}`,
        }))} />}
    </div>
    <FormError>{error}</FormError>
    {selectedCode && !result?.publication
      && <EmptyState title="Results not published" detail="The organizer publishes results once every eligible team has three submitted evaluations." />}
    {result?.publication && <>
      <section className="section-block">
        <div className="section-heading"><div>
          <p className="eyebrow">{result.eventCode} · Version {result.publication.version}</p>
          <h2>{result.title}</h2>
        </div></div>
        <RankingTable publication={result.publication} userId={user?.id} />
      </section>
      {myRow && <section className="section-block">
        <div className="section-heading"><div><p className="eyebrow">Captain appeal</p><h2>Challenge one criterion</h2></div></div>
        <form className="form-stack form-card" onSubmit={appeal}>
          <p>Your team is ranked {myRow.rank}. The recorded captain may challenge one criterion once per competition, within 18 festival hours of first publication.</p>
          <SelectField label="Criterion" name="appeal-criterion" value={criterion}
            onChange={(event) => setCriterion(event.target.value)}
            options={[
              { value: 'design', label: 'Design' },
              { value: 'execution', label: 'Execution' },
              { value: 'impact', label: 'Impact' },
            ]} />
          <label className="field">
            <span>Written grounds</span>
            <textarea value={grounds} onChange={(event) => setGrounds(event.target.value)} required rows={4} />
          </label>
          <FormError>{appealError}</FormError>
          <button className="button button-rust" type="submit">Submit appeal</button>
        </form>
      </section>}
    </>}
    {!selectedCode && <p><Link to="/program">Browse the program</Link> to find a competition.</p>}
  </>
}
