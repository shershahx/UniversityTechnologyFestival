import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useFestival } from '../data/AppContext'
import { formatPKR } from '../data/rules'
import { EmptyState, FormError, PageHeading, RestrictionPanel } from '../components/UI'

export default function EventAttendance() {
  const { code } = useParams()
  const { data, user, loadAttendance, openAttendance, saveAttendance, finaliseAttendance, say } = useFestival()
  const event = data.events.find((item) => item.code === code)
  const [attendance, setAttendance] = useState(null)
  const [decisions, setDecisions] = useState({})
  const [error, setError] = useState('')

  function adopt(view) {
    setAttendance(view)
    const next = {}
    for (const entry of view.entries || []) {
      for (const member of entry.members) {
        next[`${entry.entryId}:${member.userId}`] = member.present
      }
    }
    setDecisions(next)
  }

  useEffect(() => {
    let cancelled = false
    if (!user || user.role !== 'Organizer') return undefined
    loadAttendance(code)
      .then((view) => { if (!cancelled) adopt(view) })
      .catch((reason) => { if (!cancelled) setError(reason.message) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code])

  if (!user || user.role !== 'Organizer') {
    return <><PageHeading eyebrow="Organizer space" title="Attendance" />
      <RestrictionPanel>Sign in with an organizer account to record attendance.</RestrictionPanel></>
  }
  if (!event) {
    return <><PageHeading eyebrow="Organizer space" title="Attendance" />
      <RestrictionPanel title="Event not found">No event uses code {code}.</RestrictionPanel></>
  }

  async function run(action, message) {
    try {
      const view = await action()
      adopt(view)
      setError('')
      say(message)
    } catch (reason) {
      setError(reason.message)
    }
  }

  function save() {
    const payload = []
    for (const entry of attendance.entries) {
      for (const member of entry.members) {
        const present = decisions[`${entry.entryId}:${member.userId}`]
        if (present !== null && present !== undefined) {
          payload.push({ entryId: entry.entryId, userId: member.userId, present })
        }
      }
    }
    return run(() => saveAttendance(code, payload), `Attendance saved for ${code}.`)
  }

  const opened = Boolean(attendance?.attendanceOpenedAt)
  const final = Boolean(attendance?.attendanceFinalAt)

  return <>
    <PageHeading eyebrow="Organizer space" title={`${code} attendance`}
      description={final
        ? 'Attendance is final and cannot be revised.'
        : opened
          ? 'Mark every confirmed member present or absent. Only members of fully settled entries may be marked present.'
          : 'After registration closes, open attendance for this scheduled event. Opening fixes the venue, session and roster.'}
      action={<Link className="button button-outline" to="/manage-events">Manage Events</Link>} />
    <FormError>{error}</FormError>
    {!opened && <button className="button button-rust" type="button"
      onClick={() => run(() => openAttendance(code), `Attendance open for ${code}.`)}>
      Open attendance
    </button>}
    {opened && (attendance.entries.length
      ? <div className="record-list">{attendance.entries.map((entry) => <article className="record-row" key={entry.entryId}>
        <div className="record-main">
          <strong>{entry.teamName ? `Team ${entry.teamName}` : entry.captainName}</strong>
          <small>{entry.settled ? 'Fully settled' : `Balance outstanding: ${formatPKR(entry.balance)}`}</small>
          <ul className="attendance-list">
            {entry.members.map((member) => {
              const key = `${entry.entryId}:${member.userId}`
              return <li key={member.userId}>
                <span>{member.name}</span>
                <span className="attendance-actions">
                  <button type="button" disabled={final || !entry.settled}
                    className={`button button-small ${decisions[key] === true ? 'button-rust' : 'button-quiet'}`}
                    onClick={() => setDecisions({ ...decisions, [key]: true })}>Present</button>
                  <button type="button" disabled={final}
                    className={`button button-small ${decisions[key] === false ? 'button-rust' : 'button-quiet'}`}
                    onClick={() => setDecisions({ ...decisions, [key]: false })}>Absent</button>
                </span>
              </li>
            })}
          </ul>
        </div>
      </article>)}</div>
      : <EmptyState title="No confirmed entries" detail="Attendance covers confirmed entries only." />)}
    {opened && !final && <div className="action-row">
      <button className="button button-outline" type="button" onClick={save}>Save decisions</button>
      <button className="button button-rust" type="button"
        onClick={() => run(() => finaliseAttendance(code), `Attendance is final for ${code}.`)}>
        Make attendance final
      </button>
    </div>}
  </>
}
