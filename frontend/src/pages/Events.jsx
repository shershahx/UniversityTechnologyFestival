import { useMemo, useState } from 'react'
import { useFestival } from '../data/AppContext'
import { getCatalog } from '../data/rules'
import { EmptyState, EventCard, PageHeading, SelectField } from '../components/UI'

const PAGE_SIZE = 6

export default function Events() {
  const { data } = useFestival()
  const [filters, setFilters] = useState({ search: '', format: '', state: '', sortBy: 'default', direction: 'asc' })
  const [page, setPage] = useState(1)
  const results = useMemo(() => getCatalog(data.events, data.festival, filters), [data.events, data.festival, filters])
  const pages = Math.max(1, Math.ceil(results.length / PAGE_SIZE))
  const pageItems = results.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const changeFilter = (key, value) => { setFilters((current) => ({ ...current, [key]: value })); setPage(1) }
  function clearFilters() { setFilters({ search: '', format: '', state: '', sortBy: 'default', direction: 'asc' }); setPage(1) }

  return <>
    <PageHeading eyebrow="The programme" title="Events" description="Explore workshops and competitions across the festival. Find the right session, then check its registration window." />
    <section className="filter-panel" aria-label="Event filters">
      <label className="field search-field" htmlFor="search-events"><span className="field-label">Search title</span><input id="search-events" type="search" value={filters.search} onChange={(event) => changeFilter('search', event.target.value)} placeholder="Try ‘robotics’" /></label>
      <SelectField label="Format" name="format-filter" value={filters.format} onChange={(event) => changeFilter('format', event.target.value)} options={[{ value: '', label: 'All formats' }, { value: 'Workshop', label: 'Workshop' }, { value: 'Competition', label: 'Competition' }]} />
      <SelectField label="State" name="state-filter" value={filters.state} onChange={(event) => changeFilter('state', event.target.value)} options={[{ value: '', label: 'All states' }, { value: 'Open', label: 'Open' }, { value: 'Closed', label: 'Closed' }, { value: 'Upcoming', label: 'Upcoming' }, { value: 'Cancelled', label: 'Cancelled' }]} />
      <SelectField label="Sort by" name="sort-filter" value={filters.sortBy} onChange={(event) => changeFilter('sortBy', event.target.value)} options={[{ value: 'default', label: 'Programme order' }, { value: 'fee', label: 'Entry fee' }, { value: 'closing', label: 'Closing time' }]} />
      {filters.sortBy !== 'default' && <SelectField label="Direction" name="direction-filter" value={filters.direction} onChange={(event) => changeFilter('direction', event.target.value)} options={[{ value: 'asc', label: 'Ascending' }, { value: 'desc', label: 'Descending' }]} />}
      <button className="button button-quiet clear-button" type="button" onClick={clearFilters}>Clear Filters</button>
    </section>
    <div className="results-bar"><p><strong>{results.length}</strong> {results.length === 1 ? 'event' : 'events'} found</p><span>Showing {results.length ? (page - 1) * PAGE_SIZE + 1 : 0}–{Math.min(page * PAGE_SIZE, results.length)} of {results.length}</span></div>
    {pageItems.length ? <div className="event-grid">{pageItems.map((event) => <EventCard key={event.id} event={event} clock={data.festival.clock} />)}</div> : <EmptyState />}
    {pages > 1 && <nav className="pagination" aria-label="Event pages"><button type="button" className="button button-outline" disabled={page === 1} onClick={() => setPage((value) => value - 1)}>Previous</button><span>Page {page} of {pages}</span><button type="button" className="button button-outline" disabled={page === pages} onClick={() => setPage((value) => value + 1)}>Next</button></nav>}
  </>
}
