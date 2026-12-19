import { Link } from 'react-router-dom'
import { ENTRY_STATUS_LABELS, eventState, formatDateTime, formatPKR } from '../data/rules'
import { useFestival } from '../data/AppContext'

export function PageHeading({ eyebrow, title, description, action }) {
  return <div className="page-heading"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1>{description && <p className="page-description">{description}</p>}</div>{action && <div className="heading-action">{action}</div>}</div>
}

export function FestivalClock({ clock }) {
  return <p className="dashboard-clock"><span>Festival time · Pakistan</span><strong>{formatDateTime(clock)}</strong></p>
}

export function Field({ label, name, type = 'text', value, onChange, required = false, hint, children, min, max, step, placeholder, readOnly = false, disabled = false }) {
  return <label className="field" htmlFor={name}><span className="field-label">{label}{required && <span className="required-mark"> *</span>}</span>{children || <input id={name} name={name} type={type} value={value ?? ''} onChange={onChange} required={required} min={min} max={max} step={step} placeholder={placeholder} readOnly={readOnly} disabled={disabled} />}{hint && <small className="field-hint">{hint}</small>}</label>
}

export function SelectField({ label, name, value, onChange, options, required = false }) {
  return <label className="field" htmlFor={name}><span className="field-label">{label}{required && <span className="required-mark"> *</span>}</span><select id={name} name={name} value={value} onChange={onChange} required={required}>{options.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
}

export function StateTag({ event, clock }) {
  const state = eventState(event, clock)
  return <span className={`state-tag state-${state.toLowerCase()}`}>{state}</span>
}

export function EventCard({ event, clock, organizer, compact = false }) {
  const { data, user } = useFestival()
  const myEntry = user?.role === 'Participant'
    ? (data.entries || []).find((entry) => entry.eventId === event.id
      && ['confirmed', 'waiting'].includes(entry.status))
    : null
  return <article className={`event-card ${compact ? 'event-card-compact' : ''}`}>
    <div className="event-card-top"><span className="event-code">{event.code}</span><StateTag event={event} clock={clock} /></div>
    <h3><Link to={`/events/${event.code}`}>{event.title}</Link></h3>
    {!compact && <p className="event-description">{event.description}</p>}
    {myEntry && <p className="entry-status-line">Your status: <EntryStatusTag status={myEntry.status} /></p>}
    <div className="event-meta"><span>{event.format}</span><span>{formatPKR(event.fee)}</span><span>{event.vacancies ?? event.capacity} vacancies</span><span>Queue {event.queueSize ?? 0}</span><span>Closes {formatDateTime(event.closing, { year: undefined })}</span><span>{event.cancelledAt ? 'Cancelled' : event.allocation ? `${event.allocation.day} ${event.allocation.start}-${event.allocation.end} · ${event.allocation.venueCode}` : 'Unscheduled'}</span></div>
    {organizer && <p className="event-owner">Hosted by {organizer}</p>}
    <Link className="text-link" to={`/events/${event.code}`}>View event <span aria-hidden="true">→</span></Link>
  </article>
}

export function EmptyState({ title = 'No events found', detail = 'Try changing your filters or search terms.' }) {
  return <div className="empty-state"><span className="empty-rule" /><h3>{title}</h3><p>{detail}</p></div>
}

export function RestrictionPanel({ title = 'Sign in required', children }) {
  return <section className="restriction-panel"><p className="eyebrow">Restricted view</p><h2>{title}</h2><p>{children}</p><Link className="button button-dark" to="/sign-in">Sign In</Link></section>
}

export function FormError({ children }) {
  return children ? <p className="form-error" role="alert">{children}</p> : null
}

export function EntryStatusTag({ status }) {
  return <span className={`state-tag entry-status-${status}`}>{ENTRY_STATUS_LABELS[status] || status}</span>
}
