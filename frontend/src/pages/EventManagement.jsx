import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useFestival } from '../data/AppContext'
import { formatDateTime, formatPKR } from '../data/rules'
import { Field, FormError, PageHeading, SelectField, StateTag } from '../components/UI'

const blankEvent = () => ({ code: '', title: '', description: '', format: 'Workshop', capacity: 12, fee: 0, opening: '2027-04-19T09:00', closing: '2027-04-19T12:00' })

function EventEditor({ eventRecord, festival, onSave, onCancel }) {
  const [form, setForm] = useState(() => eventRecord ? { ...eventRecord } : blankEvent())
  const [error, setError] = useState('')
  const isLocked = Boolean(eventRecord?.published && festival.clock >= eventRecord.opening)
  function change(event) { setForm((current) => ({ ...current, [event.target.name]: event.target.value })) }
  async function submit(event) {
    event.preventDefault()
    try { await onSave(form); setError('') }
    catch (reason) { setError(reason.message) }
  }
  return <section className="form-card event-form-card"><div className="form-card-heading"><div><p className="eyebrow">{eventRecord ? `Event ${eventRecord.code}` : 'New event record'}</p><h2>{eventRecord ? 'Edit event' : 'Create Event'}</h2></div><button className="button button-quiet" type="button" onClick={onCancel}>Cancel</button></div><form className="form-stack event-form-grid" onSubmit={submit}>
    <Field label="Event code" name="code" value={form.code} onChange={change} required readOnly={Boolean(eventRecord)} hint="Uppercase English letters and digits only. Codes cannot be changed after creation." />
    <Field label="Title" name="title" value={form.title} onChange={change} required />
    <label className="field form-span" htmlFor="event-description"><span className="field-label">Description <span className="required-mark">*</span></span><textarea id="event-description" name="description" value={form.description} onChange={change} required rows="5" /></label>
    <SelectField label="Format" name="format" value={form.format} onChange={change} disabled={isLocked} options={[{ value: 'Workshop', label: 'Workshop' }, { value: 'Competition', label: 'Competition' }]} />
    <Field label="Capacity" name="capacity" type="number" value={form.capacity} onChange={change} required min="1" max="22" step="1" disabled={isLocked} hint="Whole entries, from 1 to 22." />
    <Field label="Entry fee (PKR)" name="fee" type="number" value={form.fee} onChange={change} required min="0" max="5500" step="1" disabled={isLocked} />
    <Field label="Opening time" name="opening" type="datetime-local" value={form.opening} onChange={change} required disabled={isLocked} />
    <Field label="Closing time" name="closing" type="datetime-local" value={form.closing} onChange={change} required disabled={isLocked} hint="Must be strictly before midnight on the first festival date." />
    <p className="form-hint form-span">Opening and closing times use Pakistan Standard Time (UTC+05:00).</p>
    {isLocked && <p className="form-hint form-span">This published event has opened. Only Title and Description can be changed.</p>}
    <FormError>{error}</FormError><div className="form-span form-actions"><button className="button button-rust" type="submit">Save</button><button className="button button-outline" type="button" onClick={onCancel}>Cancel</button></div>
  </form></section>
}

export default function EventManagement() {
  const { data, user, createEvent, saveEvent, publishEvent, say } = useFestival()
  const [searchParams, setSearchParams] = useSearchParams()
  const [search, setSearch] = useState('')
  if (!user || user.role !== 'Organizer') return <><PageHeading eyebrow="Organizer space" title="Manage Events" /><div className="restriction-panel"><p className="eyebrow">Restricted view</p><h2>Organizer access required</h2><p>Only organizers can manage event records. Sign in with an organizer account to continue.</p><Link className="button button-dark" to="/sign-in">Sign In</Link></div></>

  const owned = data.events.filter((event) => event.ownerId === user.id)
  const editRequested = searchParams.get('edit')
  const editing = owned.find((event) => event.code === editRequested)
  const editDenied = Boolean(editRequested && !editing)
  const isCreating = searchParams.get('new') === '1'
  const showingForm = Boolean(editing || isCreating)
  const query = search.trim().toLocaleLowerCase()
  const filtered = owned.filter((event) => !query || event.title.toLocaleLowerCase().includes(query) || event.code.toLocaleLowerCase().includes(query)).sort((a, b) => a.code.localeCompare(b.code))

  function openEdit(event) { setSearchParams({ edit: event.code }) }
  function startCreate() { setSearchParams({ new: '1' }) }
  function closeForm() { setSearchParams({}) }
  async function save(values) {
    if (editing) await saveEvent(editing.id, values)
    else await createEvent(values)
    say(editing ? `Event ${editing.code} saved.` : `Event ${values.code.toUpperCase()} created as a draft.`)
    closeForm()
  }
  async function togglePublication(event) {
    try { await publishEvent(event.id, !event.published); say(event.published ? `Event ${event.code} unpublished.` : `Event ${event.code} published.`) }
    catch (reason) { say(reason.message, 'error') }
  }

  return <>
    <PageHeading eyebrow="Organizer space" title="Manage Events" description="Search, create and update the event records you own." action={!showingForm && <button className="button button-rust" type="button" onClick={startCreate}>Create Event</button>} />
    {editDenied && <FormError>You can only edit event records that you own. This event is not in your managed programme.</FormError>}
    {showingForm ? <EventEditor key={editing?.id || 'new-event'} eventRecord={editing} festival={data.festival} onSave={save} onCancel={closeForm} /> : <>
      <section className="filter-panel manage-filter"><label className="field search-field" htmlFor="owned-search"><span className="field-label">Search owned events</span><input id="owned-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search title or code" /></label><span className="subtle-note">{owned.length} total · drafts included</span></section>
      {filtered.length ? <div className="management-list">{filtered.map((event) => <article className="management-row" key={event.id}><div className="management-primary"><span className="event-code">{event.code}</span><h3><Link className="management-title-link" to={`/events/${event.code}`}>{event.title}</Link></h3><span className="management-format">{event.format} · {formatPKR(event.fee)} · {event.occupancy ?? 0}/{event.capacity} confirmed · Queue {event.queueSize ?? 0} · {event.cancelledAt ? 'Cancelled' : event.allocation ? `${event.allocation.day} ${event.allocation.start}-${event.allocation.end} at ${event.allocation.venueCode}` : 'Unscheduled'}</span></div><div className="management-state">{event.published ? <StateTag event={event} clock={data.festival.clock} /> : <span className="state-tag state-draft">Draft</span>}<small>Closes {formatDateTime(event.closing)}</small></div><div className="management-actions"><Link className="button button-outline button-small" to={`/manage-events/${event.code}/claims`}>Claims</Link><Link className="button button-outline button-small" to={`/manage-events/${event.code}/allocation`}>Allocation</Link><Link className="button button-outline button-small" to={`/manage-events/${event.code}/attendance`}>Attendance</Link>{event.format === 'Competition' && <Link className="button button-outline button-small" to={`/manage-events/${event.code}/results`}>Results</Link>}<button type="button" className="button button-outline button-small" onClick={() => openEdit(event)}>Edit</button>{event.published ? <button type="button" className="button button-quiet button-small" disabled={data.festival.clock >= event.opening} onClick={() => togglePublication(event)}>Unpublish</button> : <button type="button" className="button button-dark button-small" disabled={data.festival.clock >= event.opening} onClick={() => togglePublication(event)}>Publish</button>}</div></article>)}</div> : <div className="empty-state"><h3>No owned events match</h3><p>Try another title or code, or create an event record.</p><button className="button button-rust" type="button" onClick={startCreate}>Create Event</button></div>}
    </>}
  </>
}
