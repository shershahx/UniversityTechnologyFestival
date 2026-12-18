const express = require('express')
const {
  formTeam,
  getMyTeams,
  inviteToTeam,
  leaveTeam,
  transferCaptaincy,
} = require('../Controller/teamController')
const { enterTeam } = require('../Controller/entryController')
const { authenticate } = require('../Middleware/authMiddleware')
const authorizeRoles = require('../Middleware/roleMiddleware')

const router = express.Router()

router.use(authenticate, authorizeRoles('Participant'))
router.post('/', formTeam)
router.get('/mine', getMyTeams)
router.post('/:teamId/invitations', inviteToTeam)
router.post('/:teamId/leave', leaveTeam)
router.post('/:teamId/transfer-captaincy', transferCaptaincy)
router.post('/:teamId/enter', enterTeam)

module.exports = router
