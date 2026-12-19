import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useFestival } from '../data/AppContext'
import { festivalDays } from '../data/scheduleRules'
import { FormError, PageHeading, RestrictionPanel, SelectField } from '../components/UI'

const TIME_OPTIONS = []
for (let hour = 9; hour <= 18; hour += 1) {
  TIME_OPTIONS.push(`${String(hour).padStart(2, '0')}:00`)
  if (hour < 18) TIME_OPTIONS.push(`${String(hour).padStart(2, '0')}:30`)
}

export default function EventAllocation() {
  const { code } = useParams()
  const { data, user, loadAllocation, allocateEvent, loadJudges, assignJudges, say } = useFestival()
  const event = data.events.find((item) => item.code === code)
  const [allocation, setAllocation] = useState(null)
  const [version, setVersion] = useState(0)
  const [values, setValues] = useState({ venueCode: '', day: '', start: '09:00', end: '10:00' })
  const [conflicts, setConflicts] = useState([])
  const [error, setError] = useState('')
  const [judges, setJudges] = useState([])
  const [judgeIds, setJudgeIds] = useState(['', '', ''])
  const [judgeError, setJudgeError] = useState('')

  useEffect(() => {
    let cancelled = false
    if (!user || user.role !== 'Organizer') return undefined
    loadAllocation(code)
      .then((result) => {
        if (cancelled) return
        setAllocation(result.allocation)
        setVersion(result.allocationVersion)
        setJudgeIds([...(result.judgeIds || []), '', '', ''].slice(0, 3))
        if (result.allocation) {
          setValues({
            venueCode: result.allocation.venueCode,
            day: result.allocation.day,
            start: result.allocation.start,
            end: result.allocation.end,
          })
        }
      })
      .catch((reason) => { if (!cancelled) setError(reason.message) })
    loadJudges()
      .then((result) => { if (!cancelled) setJudges(result.judges || []) })
      .catch(() => {})
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code])

  if (!user || user.role !== 'Organizer') {
    return <><PageHeading eyebrow="Organizer space" title="Allocation" />
      <RestrictionPanel>Sign in with an organizer account to allocate your events.</RestrictionPanel></>
  }
  if (!event) {
    return <><PageHeading eyebrow="Organizer space" title="Allocation" />
      <RestrictionPanel title="Event not found">No event uses code {code}.</RestrictionPanel></>
  }

  async function submit(formEvent) {
    formEvent.preventDefault()
    setConflicts([])
    try {
      const result = await allocateEvent(code, { ...values, version })
      setAllocation(result.allocation)
      setVersion(result.allocationVersion)
      setError('')
      say(`${code} allocated to ${result.allocation.venueCode} on ${result.allocation.day}, ${result.allocation.start}-${result.allocation.end}.`)
    } catch (reason) {
      setError(reason.message)
      setConflicts(reason.conflicts || [])
      if ('currentAllocation' in reason) {
        setAllocation(reason.currentAllocation)
        setVersion(reason.allocationVersion)
        if (reason.currentAllocation) {
          setValues({
            venueCode: reason.currentAllocation.venueCode,
            day: reason.currentAllocation.day,
            start: reason.currentAllocation.start,
            end: reason.currentAllocation.end,
          })
        }
      }
    }
  }

  async function submitJudges(formEvent) {
    formEvent.preventDefault()
    try {
      await assignJudges(code, judgeIds)
      setJudgeError('')
      say(`Judges assigned to ${code}.`)
    } catch (reason) {
      setJudgeError(reason.message)
    }
  }

  const days = festivalDays(data.festival.firstDate)

  return <>
    <PageHeading eyebrow="Organizer space" title={`${code} allocation`}
      description={allocation
        ? `Currently at ${allocation.venueCode} on ${allocation.day}, ${allocation.start}-${allocation.end} (version ${version}). An event may move but cannot revert to unscheduled.`
        : 'This published event is unscheduled. Assign it to one venue on one festival day.'}
      action={<Link className="button button-outline" to="/manage-events">Manage Events</Link>} />
    <form className="form-stack form-card" onSubmit={submit}>
      <SelectField label="Venue" name="allocation-venue" value={values.venueCode} required
        onChange={(formEvent) => setValues({ ...values, venueCode: formEvent.target.value })}
        options={[{ value: '', label: 'Select a venue' },
          ...(data.venues || []).map((venue) => ({
            value: venue.code,
            label: `${venue.code} — ${venue.name} (${venue.seats} seats)`,
          }))]} />
      <SelectField label="Festival day" name="allocation-day" value={values.day} required
        onChange={(formEvent) => setValues({ ...values, day: formEvent.target.value })}
        options={[{ value: '', label: 'Select a day' },
          ...days.map((day) => ({ value: day, label: day }))]} />
      <SelectField label="Session start" name="allocation-start" value={values.start} required
        onChange={(formEvent) => setValues({ ...values, start: formEvent.target.value })}
        options={TIME_OPTIONS.map((time) => ({ value: time, label: time }))} />
      <SelectField label="Session end" name="allocation-end" value={values.end} required
        onChange={(formEvent) => setValues({ ...values, end: formEvent.target.value })}
        options={TIME_OPTIONS.map((time) => ({ value: time, label: time }))} />
      <FormError>{error}</FormError>
      {conflicts.length > 0 && <ul className="conflict-list">
        {conflicts.map((conflict, index) => <li key={index}>{conflict.message}</li>)}
      </ul>}
      <button className="button button-rust" type="submit">
        {allocation ? 'Move session' : 'Allocate session'}
      </button>
    </form>

    {event.format === 'Competition' && <section className="section-block">
      <div className="section-heading"><div><p className="eyebrow">Evaluation</p><h2>Judges</h2></div></div>
      <form className="form-stack form-card" onSubmit={submitJudges}>
        <p>Select three distinct judges. Assignments become fixed when the first evaluation is submitted.</p>
        {[0, 1, 2].map((index) => <SelectField key={index}
          label={`Judge ${index + 1}`} name={`judge-${index}`} value={judgeIds[index]} required
          onChange={(formEvent) => {
            const next = [...judgeIds]
            next[index] = formEvent.target.value
            setJudgeIds(next)
          }}
          options={[{ value: '', label: 'Select a judge' },
            ...judges.map((judge) => ({ value: judge.id, label: `${judge.name} (${judge.email})` }))]} />)}
        <FormError>{judgeError}</FormError>
        <button className="button button-rust" type="submit">Assign judges</button>
      </form>
    </section>}
  </>
}
