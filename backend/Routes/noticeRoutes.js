const express = require('express')
const { getMyNotices, markNoticeRead } = require('../Controller/noticeController')
const { authenticate } = require('../Middleware/authMiddleware')
const authorizeRoles = require('../Middleware/roleMiddleware')
const { idempotency } = require('../Middleware/idempotencyMiddleware')

const router = express.Router()

router.use(authenticate, authorizeRoles('Participant'), idempotency)
router.get('/mine', getMyNotices)
router.post('/:noticeId/read', markNoticeRead)

module.exports = router
