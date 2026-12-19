const express = require('express')
const {
  getJudgeCompetitions,
  saveDraft,
  submitEvaluation,
} = require('../Controller/resultsController')
const { authenticate } = require('../Middleware/authMiddleware')
const authorizeRoles = require('../Middleware/roleMiddleware')
const { idempotency } = require('../Middleware/idempotencyMiddleware')

const router = express.Router()

router.use(authenticate, authorizeRoles('Judge'), idempotency)
router.get('/competitions', getJudgeCompetitions)
router.put('/competitions/:code/entries/:entryId/draft', saveDraft)
router.post('/competitions/:code/entries/:entryId/submit', submitEvaluation)

module.exports = router
