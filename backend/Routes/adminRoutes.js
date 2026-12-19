const express = require('express')
const {
  listPayments,
  verifyPayment,
  rejectPayment,
  payRefundInstallment,
  statementLookup,
  financialReport,
} = require('../Controller/paymentController')
const { auditTrace } = require('../Controller/adminController')
const { listAppeals, ruleAppeal } = require('../Controller/resultsController')
const { authenticate } = require('../Middleware/authMiddleware')
const authorizeRoles = require('../Middleware/roleMiddleware')
const { idempotency } = require('../Middleware/idempotencyMiddleware')

const router = express.Router()

router.use(authenticate, authorizeRoles('Admin'), idempotency)
router.get('/payments', listPayments)
router.post('/payments/:paymentId/verify', verifyPayment)
router.post('/payments/:paymentId/reject', rejectPayment)
router.post('/entries/:entryId/refund-installments', payRefundInstallment)
router.get('/statement', statementLookup)
router.get('/reports', financialReport)
router.get('/audit', auditTrace)
router.get('/appeals', listAppeals)
router.post('/appeals/:appealId/rule', ruleAppeal)

module.exports = router
