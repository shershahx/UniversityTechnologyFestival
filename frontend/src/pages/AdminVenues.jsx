import { useState } from 'react'
import { useFestival } from '../data/AppContext'
import { EmptyState, Field, FormError, PageHeading, RestrictionPanel } from '../components/UI'

function VenueForm({ initial, onSubmit, submitLabel }) {
  const [values, setValues] = useState(initial)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    try {
      await onSubmit(values)
      setError('')
    } catch (reason) {
      setError(reason.message)
    }
  }
  return <form className="form-stack form-card" onSubmit={submit}>
    <Field label="Venue code" name="venue-code" value={values.code} required
      onChange={(event) => setValues({ ...values, code: event.target.value })} />
    <Field label="Venue name" name="venue-name" value={values.name} required
      onChange={(event) => setValues({ ...values, name: event.target.value })} />
    <Field label="Seat count" name="venue-seats" type="number" min="1" step="1" value={values.seats} required
      onChange={(event) => setValues({ ...values, seats: event.target.value })} />
    <FormError>{error}</FormError>
    <button className="button button-rust" type="submit">{submitLabel}</button>
  </form>
}

export default function AdminVenues() {
  const { data, user, createVenue, updateVenue, say } = useFestival()
  const [editingId, setEditingId] = useState('')
  if (!user || user.role !== 'Admin') {
    return <><PageHeading eyebrow="Administrator space" title="Venues" />
      <RestrictionPanel>Sign in with an administrator account to maintain venues.</RestrictionPanel></>
  }
  return <>
    <PageHeading eyebrow="Administrator space" title="Venues"
      description="Each venue has a unique code, a name and a positive seat count. A seat reduction must preserve every existing allocation." />
    <section className="section-block">
      <div className="section-heading"><div><p className="eyebrow">New venue</p><h2>Add venue</h2></div></div>
      <VenueForm initial={{ code: '', name: '', seats: '' }} submitLabel="Create venue"
        onSubmit={async (values) => { await createVenue(values); say('Venue created.') }} />
    </section>
    <section className="section-block">
      <div className="section-heading"><div><p className="eyebrow">Existing venues</p><h2>Venues</h2></div></div>
      {data.venues?.length
        ? <div className="record-list">{data.venues.map((venue) => <article className="record-row" key={venue.id}>
          <div className="record-main">
            <span className="event-code">{venue.code}</span>
            <strong>{venue.name}</strong>
            <small>{venue.seats} seats</small>
            {editingId === venue.id && <VenueForm
              initial={{ code: venue.code, name: venue.name, seats: venue.seats }}
              submitLabel="Save venue"
              onSubmit={async (values) => {
                await updateVenue(venue.id, values)
                setEditingId('')
                say('Venue saved.')
              }} />}
          </div>
          <div className="record-actions">
            <button className="button button-quiet button-small" type="button"
              onClick={() => setEditingId(editingId === venue.id ? '' : venue.id)}>
              {editingId === venue.id ? 'Close' : 'Edit'}
            </button>
          </div>
        </article>)}</div>
        : <EmptyState title="No venues yet" detail="Create a venue so organizers can allocate sessions." />}
    </section>
  </>
}
