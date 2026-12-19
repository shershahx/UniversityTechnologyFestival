const express = require('express')
const {
  revokeInvitation,
  acceptInvitation,
  declineInvitation,
  getReceivedInvitations,
  getSentInvitations,
} = require('../Controller/teamController')
const { authenticate } = require('../Middleware/authMiddleware')
const authorizeRoles = require('../Middleware/roleMiddleware')
const { idempotency } = require('../Middleware/idempotencyMiddleware')

const router = express.Router()

router.use(authenticate, authorizeRoles('Participant'), idempotency)
router.get('/received', getReceivedInvitations)
router.get('/sent', getSentInvitations)
router.post('/:invitationId/revoke', revokeInvitation)
router.post('/:invitationId/accept', acceptInvitation)
router.post('/:invitationId/decline', declineInvitation)

module.exports = router
