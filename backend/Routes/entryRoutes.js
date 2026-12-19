const express = require('express')
const {
  requestWorkshopEntry,
  withdrawEntry,
  getMyEntries,
} = require('../Controller/entryController')
const { submitPayment } = require('../Controller/paymentController')
const { authenticate } = require('../Middleware/authMiddleware')
const authorizeRoles = require('../Middleware/roleMiddleware')
const { idempotency } = require('../Middleware/idempotencyMiddleware')

const router = express.Router()

router.get('/mine', authenticate, authorizeRoles('Participant'), getMyEntries)
router.post('/workshop/:code', authenticate, authorizeRoles('Participant'), idempotency, requestWorkshopEntry)
// The entrant, the recorded captain or the event owner may withdraw.
router.post('/:entryId/withdraw', authenticate, idempotency, withdrawEntry)
router.post('/:entryId/payments', authenticate, authorizeRoles('Participant'), idempotency, submitPayment)

module.exports = router
