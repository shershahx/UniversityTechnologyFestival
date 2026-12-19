import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useFestival } from '../data/AppContext'
import { FormError, PageHeading, RestrictionPanel } from '../components/UI'
import { RankingTable } from './Results'

export default function EventResults() {
  const { code } = useParams()
  const { data, user, loadResults, publishResults, say } = useFestival()
  const event = data.events.find((item) => item.code === code)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    loadResults(code)
      .then((response) => { if (!cancelled) setResult(response) })
      .catch((reason) => { if (!cancelled) setError(reason.message) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, data.events])

  if (!user || user.role !== 'Organizer') {
    return <><PageHeading eyebrow="Organizer space" title="Results" />
      <RestrictionPanel>Sign in with an organizer account to publish results.</RestrictionPanel></>
  }
  if (!event) {
    return <><PageHeading eyebrow="Organizer space" title="Results" />
      <RestrictionPanel title="Event not found">No event uses code {code}.</RestrictionPanel></>
  }

  async function publish() {
    try {
      const publication = await publishResults(code)
      setResult(await loadResults(code))
      setError('')
      say(`Results published for ${code} (version ${publication.version}).`)
    } catch (reason) {
      setError(reason.message)
    }
  }

  return <>
    <PageHeading eyebrow="Organizer space" title={`${code} results`}
      description={result?.publication
        ? `Published version ${result.publication.version}. Publication locks ordinary edits; accepted appeals publish a new version.`
        : 'Publish once every eligible team has three submitted evaluations and at least one team qualifies.'}
      action={<Link className="button button-outline" to="/manage-events">Manage Events</Link>} />
    <FormError>{error}</FormError>
    {!result?.publication && <button className="button button-rust" type="button" onClick={publish}>
      Publish results
    </button>}
    {result?.publication && <RankingTable publication={result.publication} userId={user.id} />}
    <p><Link to={`/results/${code}`}>View public results and versions</Link></p>
  </>
}
