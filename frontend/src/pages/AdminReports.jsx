import { useEffect, useState } from 'react'
import { useFestival } from '../data/AppContext'
import { formatInstant, formatPKR } from '../data/rules'
import { EmptyState, FormError, PageHeading, RestrictionPanel, SelectField } from '../components/UI'

export default function AdminReports() {
  const { data, user, financialReport, auditTrace } = useFestival()
  const [organizerId, setOrganizerId] = useState('')
  const [eventCode, setEventCode] = useState('')
  const [report, setReport] = useState(null)
  const [category, setCategory] = useState('')
  const [records, setRecords] = useState([])
  const [error, setError] = useState('')

  const organizers = data.users.filter((item) => item.role === 'Organizer')

  useEffect(() => {
    if (!user || user.role !== 'Admin') return undefined
    let cancelled = false
    Promise.all([
      financialReport({ organizerId, eventCode }),
      auditTrace({ eventCode, category }),
    ])
      .then(([reportResult, auditResult]) => {
        if (cancelled) return
        setReport(reportResult)
        setRecords(auditResult.records || [])
        setError('')
      })
      .catch((reason) => { if (!cancelled) setError(reason.message) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizerId, eventCode, category, data.events])

  if (!user || user.role !== 'Admin') {
    return <><PageHeading eyebrow="Administrator space" title="Reports" />
      <RestrictionPanel>Sign in with an administrator account to view reports.</RestrictionPanel></>
  }

  return <>
    <PageHeading eyebrow="Administrator space" title="Reports"
      description="Filter jointly by organizer and event. Net cash retained is verified receipts less refunds paid." />
    <div className="filter-bar">
      <SelectField label="Organizer" name="report-organizer" value={organizerId}
        onChange={(event) => setOrganizerId(event.target.value)}
        options={[{ value: '', label: 'All organizers' },
          ...organizers.map((organizer) => ({ value: organizer.id, label: organizer.name }))]} />
      <SelectField label="Event" name="report-event" value={eventCode}
        onChange={(event) => setEventCode(event.target.value)}
        options={[{ value: '', label: 'All events' },
          ...data.events.map((event) => ({ value: event.code, label: `${event.code} — ${event.title}` }))]} />
    </div>
    <FormError>{error}</FormError>
    {report && <>
      <div className="stat-strip">
        <div><span>Confirmed</span><strong>{report.countsByStatus.confirmed}</strong></div>
        <div><span>Waiting</span><strong>{report.countsByStatus.waiting}</strong></div>
        <div><span>Withdrawn</span><strong>{report.countsByStatus.withdrawn}</strong></div>
        <div><span>Expired</span><strong>{report.countsByStatus.expired}</strong></div>
      </div>
      <div className="stat-strip">
        <div><span>Verified receipts</span><strong>{formatPKR(report.verifiedReceipts)}</strong></div>
        <div><span>Refunds paid</span><strong>{formatPKR(report.refundsPaid)}</strong></div>
        <div><span>Refunds outstanding</span><strong>{formatPKR(report.refundsOutstanding)}</strong></div>
        <div><span>Net cash retained</span><strong>{formatPKR(report.netCashRetained)}</strong></div>
      </div>
    </>}

    <section className="section-block">
      <div className="section-heading"><div><p className="eyebrow">Audit trace</p><h2>Allocations, payments, cancellations, rulings</h2></div></div>
      <div className="filter-bar">
        <SelectField label="Action category" name="audit-category" value={category}
          onChange={(event) => setCategory(event.target.value)}
          options={[
            { value: '', label: 'All categories' },
            { value: 'allocation', label: 'Allocations' },
            { value: 'payment', label: 'Payments' },
            { value: 'cancellation', label: 'Cancellations' },
            { value: 'ruling', label: 'Rulings' },
          ]} />
      </div>
      {records.length
        ? <div className="record-list">{records.map((record) => <article className="record-row" key={record.id}>
          <div className="record-main">
            <span className="event-code">{record.eventCode}</span>
            <strong>{record.category} · {record.action}</strong>
            <small>Actor {record.actorName} · {formatInstant(record.at)}
              {record.entryId ? ` · Entry ${record.entryId}` : ''}</small>
            <small>Before: {record.before ? JSON.stringify(record.before) : '—'}</small>
            <small>After: {record.after ? JSON.stringify(record.after) : '—'}</small>
          </div>
        </article>)}</div>
        : <EmptyState title="No audit records" detail="Allocations, payments, cancellations and rulings appear here." />}
    </section>
  </>
}
