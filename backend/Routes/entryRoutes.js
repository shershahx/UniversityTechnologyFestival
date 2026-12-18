const express = require('express')
const {
  requestWorkshopEntry,
  withdrawEntry,
  getMyEntries,
} = require('../Controller/entryController')
const { authenticate } = require('../Middleware/authMiddleware')
const authorizeRoles = require('../Middleware/roleMiddleware')

const router = express.Router()

router.get('/mine', authenticate, authorizeRoles('Participant'), getMyEntries)
router.post('/workshop/:code', authenticate, authorizeRoles('Participant'), requestWorkshopEntry)
// The entrant, the recorded captain or the event owner may withdraw.
router.post('/:entryId/withdraw', authenticate, withdrawEntry)

module.exports = router
