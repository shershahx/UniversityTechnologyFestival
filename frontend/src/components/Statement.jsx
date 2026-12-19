import { useState } from 'react'
import { useFestival } from '../data/AppContext'
import { formatInstant, formatPKR } from '../data/rules'
import { FormError } from './UI'

// Statement for one confirmed entry: fee, discount, charge, verified
// amount, balance, refund entitlement, installments and refund still due.
export function StatementBlock({ entry, statement, canPay = false }) {
  const { submitPayment, say } = useFestival()
  const [reference, setReference] = useState('')
  const [error, setError] = useState('')
  if (!statement) return null

  async function pay(event) {
    event.preventDefault()
    try {
      await submitPayment(entry.id, reference)
      setReference('')
      setError('')
      say('Simulated payment submitted for verification.')
    } catch (reason) {
      setError(reason.message)
    }
  }

  return <div className="statement-block">
    <dl className="statement-grid">
      <div><dt>Original fee</dt><dd>{formatPKR(statement.originalFee)}</dd></div>
      <div><dt>Discount</dt><dd>{statement.discount ? `−${formatPKR(statement.discount)}` : formatPKR(0)}</dd></div>
      <div><dt>Charge</dt><dd>{formatPKR(statement.charge)}</dd></div>
      <div><dt>Verified amount</dt><dd>{formatPKR(statement.verifiedAmount)}</dd></div>
      <div><dt>Balance</dt><dd>{statement.voided ? 'Void' : formatPKR(statement.balance)}</dd></div>
      <div><dt>Status</dt><dd>{statement.voided ? 'Voided' : statement.settled ? 'Settled' : 'Outstanding'}</dd></div>
      {statement.refundEntitlement > 0 && <>
        <div><dt>Refund entitlement</dt><dd>{formatPKR(statement.refundEntitlement)}</dd></div>
        <div><dt>Refunds paid</dt><dd>{formatPKR(statement.refundsPaid)}</dd></div>
        <div><dt>Refund still due</dt><dd>{formatPKR(statement.refundDue)}</dd></div>
      </>}
    </dl>
    {statement.payments?.length > 0 && <ul className="statement-lines">
      {statement.payments.map((payment) => <li key={payment.id}>
        Payment {payment.reference} · {formatPKR(payment.amount)} · {payment.status}
        {payment.rejectionReason ? ` · Reason: ${payment.rejectionReason}` : ''}
        {' · '}{formatInstant(payment.submittedAt)}
      </li>)}
    </ul>}
    {statement.installments?.length > 0 && <ul className="statement-lines">
      {statement.installments.map((installment) => <li key={installment.id}>
        Refund installment {installment.transactionId} · {formatPKR(installment.amount)}
        {' · '}{formatInstant(installment.paidAt)}
      </li>)}
    </ul>}
    {canPay && !statement.settled && !statement.voided && statement.balance > 0 && (
      statement.pendingPayment
        ? <p className="statement-note">Payment {statement.pendingPayment.reference} is pending verification.</p>
        : <form className="inline-form" onSubmit={pay}>
          <label>
            <span>Payment reference</span>
            <input value={reference} onChange={(event) => setReference(event.target.value)} required
              placeholder="Unique reference" />
          </label>
          <button className="button button-rust button-small" type="submit">
            Pay {formatPKR(statement.balance)}
          </button>
        </form>
    )}
    <FormError>{error}</FormError>
  </div>
}
