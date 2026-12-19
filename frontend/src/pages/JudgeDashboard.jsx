import { useState } from 'react'
import { useFestival } from '../data/AppContext'
import { EmptyState, FormError, PageHeading, RestrictionPanel } from '../components/UI'

const CRITERIA = [
  { key: 'design', label: 'Design' },
  { key: 'execution', label: 'Execution' },
  { key: 'impact', label: 'Impact' },
]

function TeamEvaluation({ competition, team }) {
  const { saveDraft, submitEvaluation, say } = useFestival()
  const initial = team.submittedScores || team.draftScores || {}
  const [scores, setScores] = useState({
    design: initial.design ?? '',
    execution: initial.execution ?? '',
    impact: initial.impact ?? '',
  })
  const [error, setError] = useState('')
  const locked = competition.resultsPublished

  async function run(action, message) {
    try {
      await action()
      setError('')
      say(message)
    } catch (reason) {
      setError(reason.message)
    }
  }

  return <article className="record-row">
    <div className="record-main">
      <strong>Team {team.teamName}</strong>
      <small>Captain {team.captainName} · Roster: {team.roster.join(', ')}</small>
      <small>
        {team.submittedScores
          ? `Submitted: Design ${team.submittedScores.design}, Execution ${team.submittedScores.execution}, Impact ${team.submittedScores.impact} (${team.submissionVersions} version${team.submissionVersions === 1 ? '' : 's'})`
          : team.draftScores ? 'Private draft saved' : 'No evaluation yet'}
      </small>
      <div className="score-grid">
        {CRITERIA.map(({ key, label }) => <label key={key} className="field">
          <span>{label} (0-100)</span>
          <input type="number" min="0" max="100" step="1" disabled={locked}
            value={scores[key]}
            onChange={(event) => setScores({ ...scores, [key]: event.target.value })} />
        </label>)}
      </div>
      <FormError>{error}</FormError>
      {!locked && <div className="action-row">
        <button className="button button-quiet button-small" type="button"
          onClick={() => run(
            () => saveDraft(competition.eventCode, team.entryId, scores),
            'Draft saved privately.'
          )}>Save draft</button>
        <button className="button button-rust button-small" type="button"
          onClick={() => run(
            () => submitEvaluation(competition.eventCode, team.entryId, scores),
            `Evaluation submitted for team ${team.teamName}.`
          )}>{team.submittedScores ? 'Revise submission' : 'Submit evaluation'}</button>
      </div>}
      {locked && <small>Results are published; evaluations are locked.</small>}
    </div>
  </article>
}

export default function JudgeDashboard() {
  const { data, user } = useFestival()
  if (!user || user.role !== 'Judge') {
    return <><PageHeading eyebrow="Judge space" title="Judging" />
      <RestrictionPanel>Sign in with a judge account to see your assigned competitions.</RestrictionPanel></>
  }
  const competitions = data.judgeCompetitions || []
  return <>
    <PageHeading eyebrow="Judge space" title="Judging"
      description="Your assigned competitions, eligible teams and evaluation progress. Drafts stay private; submitted versions are preserved." />
    {competitions.length
      ? competitions.map((competition) => <section className="section-block" key={competition.eventCode}>
        <div className="section-heading"><div>
          <p className="eyebrow">{competition.eventCode}
            {competition.allocation
              ? ` · ${competition.allocation.day} ${competition.allocation.start}-${competition.allocation.end} · Venue ${competition.allocation.venueCode}`
              : ' · Unscheduled'}</p>
          <h2>{competition.title}</h2>
          <p>Progress: {competition.progress.submitted} of {competition.progress.eligible} eligible teams submitted.</p>
        </div></div>
        {!competition.attendanceFinal
          ? <EmptyState title="Attendance not final" detail="Eligible teams appear after attendance is final." />
          : competition.eligibleTeams.length
            ? <div className="record-list">
              {competition.eligibleTeams.map((team) => <TeamEvaluation
                key={team.entryId} competition={competition} team={team} />)}
            </div>
            : <EmptyState title="No eligible teams" detail="No team qualified for evaluation." />}
      </section>)
      : <EmptyState title="No assigned competitions" detail="Competitions assigned to you by their organizer appear here." />}
  </>
}
