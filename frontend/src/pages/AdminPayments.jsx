import { useEffect, useState } from 'react'
import { useFestival } from '../data/AppContext'
import { formatInstant, formatPKR } from '../data/rules'
import { EmptyState, Field, FormError, PageHeading, RestrictionPanel, SelectField } from '../components/UI'
import { StatementBlock } from '../components/Statement'

function PaymentRow({ payment, reload }) {
  const { decidePayment, say } = useFestival()
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  async function decide(decision) {
    try {
      await decidePayment(payment.id, decision, reason)
      setError('')
      say(decision === 'verified' ? 'Payment verified.' : 'Payment rejected.')
      await reload()
    } catch (failure) {
      setError(failure.message)
    }
  }
  return <article className="record-row">
    <div className="record-main">
      <span className="event-code">{payment.eventCode}</span>
      <strong>{payment.reference} · {formatPKR(payment.amount)}</strong>
      <small>Payer {payment.payerName} · Entry {payment.entryId} · {payment.status}</small>
      <small>Submitted {formatInstant(payment.submittedAt)}
        {payment.decidedAt ? ` · Decided ${formatInstant(payment.decidedAt)}` : ''}
        {payment.rejectionReason ? ` · Reason: ${payment.rejectionReason}` : ''}
        {payment.voidedReason ? ` · Voided by ${payment.voidedReason}` : ''}</small>
      {payment.eventCancelledAt && <small>
        {payment.verifiedBeforeCancellation
          ? 'Verified before cancellation — fully refundable.'
          : payment.pendingAtCancellation
            ? 'Awaiting decision at cancellation — voided, not refundable.'
            : 'Event cancelled.'}
      </small>}
      <FormError>{error}</FormError>
    </div>
    {payment.status === 'pending' && <div className="record-actions payment-actions">
      <button className="button button-rust button-small" type="button" onClick={() => decide('verified')}>
        Verify
      </button>
      <input value={reason} onChange={(event) => setReason(event.target.value)}
        placeholder="Rejection reason" aria-label="Rejection reason" />
      <button className="button button-quiet button-small" type="button" onClick={() => decide('rejected')}>
        Reject
      </button>
    </div>}
  </article>
}

export default function AdminPayments() {
  const { data, user, loadPayments, statementLookup, payRefundInstallment, say } = useFestival()
  const [status, setStatus] = useState('')
  const [payments, setPayments] = useState([])
  const [error, setError] = useState('')
  const [lookup, setLookup] = useState({ entryId: '', reference: '' })
  const [statement, setStatement] = useState(null)
  const [lookupError, setLookupError] = useState('')
  const [installment, setInstallment] = useState({ transactionId: '', amount: '' })

  async function reload() {
    const result = await loadPayments({ status })
    setPayments(result.payments || [])
  }

  useEffect(() => {
    if (!user || user.role !== 'Admin') return undefined
    let cancelled = false
    loadPayments({ status })
      .then((result) => { if (!cancelled) { setPayments(result.payments || []); setError('') } })
      .catch((reason) => { if (!cancelled) setError(reason.message) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, data.events])

  if (!user || user.role !== 'Admin') {
    return <><PageHeading eyebrow="Administrator space" title="Payments" />
      <RestrictionPanel>Sign in with an administrator account to verify payments.</RestrictionPanel></>
  }

  async function lookupStatement(event) {
    event.preventDefault()
    try {
      const result = await statementLookup({
        entryId: lookup.entryId.trim() || undefined,
        reference: lookup.reference.trim() || undefined,
      })
      setStatement(result.statement)
      setLookupError('')
    } catch (reason) {
      setStatement(null)
      setLookupError(reason.message)
    }
  }

  async function payInstallment(event) {
    event.preventDefault()
    try {
      await payRefundInstallment(statement.entryId, installment.transactionId, installment.amount)
      setInstallment({ transactionId: '', amount: '' })
      setLookupError('')
      say('Refund installment recorded.')
      const result = await statementLookup({ entryId: statement.entryId })
      setStatement(result.statement)
    } catch (reason) {
      setLookupError(reason.message)
    }
  }

  return <>
    <PageHeading eyebrow="Administrator space" title="Payments"
      description="Verify or reject pending simulated payments, look up statements, and settle refunds in installments." />
    <div className="filter-bar">
      <SelectField label="Status" name="payment-status" value={status}
        onChange={(event) => setStatus(event.target.value)}
        options={[
          { value: '', label: 'All payments' },
          { value: 'pending', label: 'Pending' },
          { value: 'verified', label: 'Verified' },
          { value: 'rejected', label: 'Rejected' },
          { value: 'voided', label: 'Voided' },
        ]} />
    </div>
    <FormError>{error}</FormError>
    {payments.length
      ? <div className="record-list">{payments.map((payment) => <PaymentRow
        key={payment.id} payment={payment} reload={reload} />)}</div>
      : <EmptyState title="No payments" detail="Submitted payments appear here for verification." />}

    <section className="section-block">
      <div className="section-heading"><div><p className="eyebrow">Statement history</p><h2>Look up by entry ID or reference</h2></div></div>
      <form className="form-stack form-card" onSubmit={lookupStatement}>
        <Field label="Entry ID" name="lookup-entry" value={lookup.entryId}
          onChange={(event) => setLookup({ ...lookup, entryId: event.target.value })} />
        <Field label="Payment reference" name="lookup-reference" value={lookup.reference}
          onChange={(event) => setLookup({ ...lookup, reference: event.target.value })} />
        <FormError>{lookupError}</FormError>
        <button className="button button-rust" type="submit">Retrieve statement</button>
      </form>
      {statement && <article className="record-row">
        <div className="record-main">
          <span className="event-code">{statement.eventCode}</span>
          <strong>{statement.teamName ? `Team ${statement.teamName}` : statement.captainName}</strong>
          <small>Entry {statement.entryId} · {statement.entryStatus}</small>
          <StatementBlock entry={{ id: statement.entryId }} statement={statement} />
          {statement.refundDue > 0 && <form className="inline-form" onSubmit={payInstallment}>
            <label>
              <span>Transaction ID</span>
              <input value={installment.transactionId} required
                onChange={(event) => setInstallment({ ...installment, transactionId: event.target.value })} />
            </label>
            <label>
              <span>Amount (PKR)</span>
              <input type="number" min="1" step="1" value={installment.amount} required
                onChange={(event) => setInstallment({ ...installment, amount: event.target.value })} />
            </label>
            <button className="button button-rust button-small" type="submit">
              Pay installment (due {formatPKR(statement.refundDue)})
            </button>
          </form>}
        </div>
      </article>}
    </section>
  </>
}
