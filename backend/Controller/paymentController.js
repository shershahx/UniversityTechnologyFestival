const Entry = require('../Models/Entry')
const Event = require('../Models/Event')
const Invoice = require('../Models/Invoice')
const Payment = require('../Models/Payment')
const RefundInstallment = require('../Models/RefundInstallment')
const { withEntryTransaction, ensureInvoice } = require('../utils/entryService')
const { audit, buildStatement, responseInstallment, responsePayment } = require('../utils/task3Service')
const { httpError } = require('../utils/httpError')

function normalizeReference(reference) {
  return String(reference || '').trim().toLocaleLowerCase()
}

async function submitPayment(req, res, next) {
  try {
    const reference = String(req.body.reference || '').trim()
    if (!reference) throw httpError(400, 'A payment reference is required.')
    const normalized = normalizeReference(reference)
    const outcome = await withEntryTransaction(async ({ session, now }) => {
      const entry = await Entry.findById(req.params.entryId).session(session)
      if (!entry) throw httpError(404, 'Entry not found.')
      if (String(entry.captainId) !== req.user.id) {
        throw httpError(403, 'Only the workshop entrant or the captain recorded at confirmation may submit payment.')
      }
      const existing = await Payment.findOne({ referenceNormalized: normalized }).session(session)
      if (existing) {
        // An identical request retried after a lost response leaves one
        // recorded outcome; reuse for a different operation is rejected.
        if (String(existing.entryId) === String(entry._id)
          && String(existing.payerId) === req.user.id
          && existing.status !== 'rejected' && existing.status !== 'voided') {
          return { payment: existing, repeated: true }
        }
        throw httpError(409, 'That payment reference has already been used. A replacement requires a fresh reference.')
      }
      if (entry.status !== 'confirmed') {
        throw httpError(409, 'Payment can be submitted only for a confirmed entry.')
      }
      const event = await Event.findById(entry.eventId).session(session)
      if (event.cancelledAt) throw httpError(409, 'This event has been cancelled.')
      const invoice = await ensureInvoice(session, entry, event)
      const statement = await buildStatement(session, entry, event)
      if (statement.settled || statement.balance <= 0) {
        throw httpError(409, 'This invoice is settled and cannot accept further payments.')
      }
      if (statement.pendingPayment) {
        throw httpError(409, 'A payment submission is already pending for this entry.')
      }
      const [payment] = await Payment.create([{
        entryId: entry._id,
        invoiceId: invoice._id,
        eventId: event._id,
        eventCode: event.code,
        payerId: req.user.id,
        payerName: req.user.name,
        reference,
        referenceNormalized: normalized,
        amount: statement.balance,
        status: 'pending',
        submittedAt: now,
      }], { session })
      await audit(session, {
        category: 'payment', action: 'payment_submitted', event, entryId: entry._id,
        actor: { id: req.user.id, name: req.user.name }, now,
        before: { balance: statement.balance },
        after: { status: 'pending', reference, amount: statement.balance },
      })
      return { payment, repeated: false }
    })
    return res.status(outcome.repeated ? 200 : 201).json({
      message: outcome.repeated
        ? 'Payment submission already recorded.'
        : 'Simulated payment submitted for verification.',
      payment: responsePayment(outcome.payment),
    })
  } catch (error) {
    if (error.code === 11000) {
      return next(httpError(409, 'That payment reference has already been used. A replacement requires a fresh reference.'))
    }
    return next(error)
  }
}

async function listPayments(req, res, next) {
  try {
    const filter = {}
    if (req.query.status) filter.status = String(req.query.status)
    if (req.query.eventCode) filter.eventCode = String(req.query.eventCode).trim().toUpperCase()
    const payments = await Payment.find(filter).sort({ submittedAt: -1, _id: -1 }).lean()
    const eventIds = [...new Set(payments.map((payment) => String(payment.eventId)))]
    const events = await Event.find({ _id: { $in: eventIds } }, 'code cancelledAt').lean()
    const eventById = new Map(events.map((event) => [String(event._id), event]))
    return res.status(200).json({
      payments: payments.map((payment) => {
        const event = eventById.get(String(payment.eventId))
        return {
          ...responsePayment(payment),
          eventCancelledAt: event?.cancelledAt || null,
          verifiedBeforeCancellation: Boolean(event?.cancelledAt && payment.status === 'verified'
            && payment.decidedAt && payment.decidedAt < event.cancelledAt),
          pendingAtCancellation: payment.voidedReason === 'cancellation',
        }
      }),
      count: payments.length,
    })
  } catch (error) {
    return next(error)
  }
}

async function decidePayment(req, res, next, decision) {
  try {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : ''
    if (decision === 'rejected' && !reason) {
      throw httpError(400, 'A reason is required to reject a payment.')
    }
    const payment = await withEntryTransaction(async ({ session, now }) => {
      const record = await Payment.findById(req.params.paymentId).session(session)
      if (!record) throw httpError(404, 'Payment not found.')
      // Repeating a completed decision does not repeat its effects.
      if (record.status === decision) return record
      if (record.status !== 'pending') {
        throw httpError(409, `This payment is already ${record.status}.`)
      }
      const before = { status: record.status, reference: record.reference, amount: record.amount }
      record.status = decision
      record.decidedAt = now
      record.decidedById = req.user.id
      if (decision === 'rejected') record.rejectionReason = reason
      await record.save({ session })
      const event = await Event.findById(record.eventId).session(session)
      await audit(session, {
        category: 'payment',
        action: decision === 'verified' ? 'payment_verified' : 'payment_rejected',
        event, entryId: record.entryId,
        actor: { id: req.user.id, name: req.user.name }, now,
        before,
        after: { status: decision, reference: record.reference, amount: record.amount, reason },
      })
      return record
    })
    return res.status(200).json({
      message: decision === 'verified' ? 'Payment verified.' : 'Payment rejected.',
      payment: responsePayment(payment),
    })
  } catch (error) {
    return next(error)
  }
}

async function verifyPayment(req, res, next) {
  return decidePayment(req, res, next, 'verified')
}

async function rejectPayment(req, res, next) {
  return decidePayment(req, res, next, 'rejected')
}

async function payRefundInstallment(req, res, next) {
  try {
    const transactionId = String(req.body.transactionId || '').trim()
    const amount = Number(req.body.amount)
    if (!transactionId) throw httpError(400, 'A transaction ID is required.')
    if (!Number.isInteger(amount) || amount < 1) {
      throw httpError(400, 'Installment amount must be a positive whole number of rupees.')
    }
    const normalized = normalizeReference(transactionId)
    const outcome = await withEntryTransaction(async ({ session, now }) => {
      const entry = await Entry.findById(req.params.entryId).session(session)
      if (!entry) throw httpError(404, 'Entry not found.')
      const existing = await RefundInstallment.findOne({ transactionNormalized: normalized }).session(session)
      if (existing) {
        if (String(existing.entryId) === String(entry._id) && existing.amount === amount) {
          return { installment: existing, repeated: true }
        }
        throw httpError(409, 'That transaction ID has already been used for a different operation.')
      }
      const event = await Event.findById(entry.eventId).session(session)
      const statement = await buildStatement(session, entry, event)
      if (!statement || statement.refundDue <= 0) {
        throw httpError(409, 'No refund is outstanding for this entry.')
      }
      if (amount > statement.refundDue) {
        throw httpError(409, `An installment may not exceed the unpaid entitlement of PKR ${statement.refundDue}.`)
      }
      const invoice = await Invoice.findOne({ entryId: entry._id }).session(session)
      const verified = await Payment.findOne({ entryId: entry._id, status: 'verified' }).session(session).lean()
      const [installment] = await RefundInstallment.create([{
        entryId: entry._id,
        invoiceId: invoice._id,
        eventId: event._id,
        eventCode: event.code,
        payerId: verified ? verified.payerId : null,
        transactionId,
        transactionNormalized: normalized,
        amount,
        paidAt: now,
        paidById: req.user.id,
      }], { session })
      await audit(session, {
        category: 'payment', action: 'refund_installment', event, entryId: entry._id,
        actor: { id: req.user.id, name: req.user.name }, now,
        before: { refundDue: statement.refundDue },
        after: { transactionId, amount, refundDue: statement.refundDue - amount },
      })
      return { installment, repeated: false }
    })
    return res.status(outcome.repeated ? 200 : 201).json({
      message: outcome.repeated ? 'Refund installment already recorded.' : 'Refund installment recorded.',
      installment: responseInstallment(outcome.installment),
    })
  } catch (error) {
    if (error.code === 11000) {
      return next(httpError(409, 'That transaction ID has already been used for a different operation.'))
    }
    return next(error)
  }
}

async function statementLookup(req, res, next) {
  try {
    let entry = null
    if (req.query.reference) {
      const payment = await Payment.findOne({
        referenceNormalized: normalizeReference(req.query.reference),
      }).lean()
      if (!payment) throw httpError(404, 'No payment uses that reference.')
      entry = await Entry.findById(payment.entryId).lean()
    } else if (req.query.entryId) {
      entry = await Entry.findById(String(req.query.entryId)).lean().catch(() => null)
      if (!entry) throw httpError(404, 'Entry not found.')
    } else {
      throw httpError(400, 'Provide an entry ID or a payment reference.')
    }
    const event = await Event.findById(entry.eventId).lean()
    const statement = await buildStatement(null, entry, event)
    if (!statement) throw httpError(404, 'This entry has no invoice.')
    return res.status(200).json({ statement })
  } catch (error) {
    return next(error)
  }
}

// Reports filtered jointly by organizer and event: entry counts by status,
// verified receipts, refunds paid, refunds outstanding and net retained.
async function financialReport(req, res, next) {
  try {
    const eventFilter = {}
    if (req.query.organizerId) eventFilter.ownerId = String(req.query.organizerId)
    if (req.query.eventCode) eventFilter.code = String(req.query.eventCode).trim().toUpperCase()
    const events = await Event.find(eventFilter).lean()
    const eventIds = events.map((event) => event._id)
    const [entries, payments, invoices, installments] = await Promise.all([
      Entry.find({ eventId: { $in: eventIds } }).lean(),
      Payment.find({ eventId: { $in: eventIds }, status: 'verified' }).lean(),
      Invoice.find({ eventId: { $in: eventIds } }).lean(),
      RefundInstallment.find({ eventId: { $in: eventIds } }).lean(),
    ])
    const countsByStatus = { confirmed: 0, waiting: 0, withdrawn: 0, expired: 0 }
    for (const entry of entries) {
      if (countsByStatus[entry.status] !== undefined) countsByStatus[entry.status] += 1
    }
    const verifiedReceipts = payments.reduce((total, payment) => total + payment.amount, 0)
    const refundsPaid = installments.reduce((total, item) => total + item.amount, 0)
    const paidByEntry = new Map()
    for (const item of installments) {
      const key = String(item.entryId)
      paidByEntry.set(key, (paidByEntry.get(key) || 0) + item.amount)
    }
    const refundsOutstanding = invoices.reduce((total, invoice) => total
      + Math.max(0, invoice.refundEntitlement - (paidByEntry.get(String(invoice.entryId)) || 0)), 0)
    return res.status(200).json({
      organizerId: req.query.organizerId || '',
      eventCode: req.query.eventCode || '',
      eventCount: events.length,
      countsByStatus,
      verifiedReceipts,
      refundsPaid,
      refundsOutstanding,
      netCashRetained: verifiedReceipts - refundsPaid,
    })
  } catch (error) {
    return next(error)
  }
}

module.exports = {
  submitPayment,
  listPayments,
  verifyPayment,
  rejectPayment,
  payRefundInstallment,
  statementLookup,
  financialReport,
}
