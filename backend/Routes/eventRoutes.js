const express = require('express')
const {
  getCatalog,
  getDeadlines,
  getEvent,
  getOwnedEvents,
  getAdminEvents,
  getOwnedEventStats,
  createEvent,
  updateEvent,
  setPublication,
} = require('../Controller/eventController')
const { getEventClaims } = require('../Controller/entryController')
const {
  getProgram,
  getAllocation,
  allocateEvent,
  assignJudges,
  openAttendance,
  getAttendance,
  saveAttendance,
  finaliseAttendance,
} = require('../Controller/scheduleController')
const {
  publishResults,
  getResults,
  getStanding,
  submitAppeal,
} = require('../Controller/resultsController')
const { cancelEvent } = require('../Controller/adminController')
const { authenticate, optionalAuthenticate } = require('../Middleware/authMiddleware')
const authorizeRoles = require('../Middleware/roleMiddleware')

const router = express.Router()

router.get('/deadlines', getDeadlines)
router.get('/program', getProgram)
router.get('/mine/stats', authenticate, authorizeRoles('Organizer'), getOwnedEventStats)
router.get('/admin', authenticate, authorizeRoles('Admin'), getAdminEvents)
router.get('/mine', authenticate, authorizeRoles('Organizer'), getOwnedEvents)
router.get('/', getCatalog)
router.get('/:code/claims', authenticate, authorizeRoles('Organizer'), getEventClaims)
router.get('/:code/allocation', authenticate, authorizeRoles('Organizer'), getAllocation)
router.post('/:code/allocation', authenticate, authorizeRoles('Organizer'), allocateEvent)
router.put('/:code/judges', authenticate, authorizeRoles('Organizer'), assignJudges)
router.get('/:code/attendance', authenticate, authorizeRoles('Organizer'), getAttendance)
router.post('/:code/attendance/open', authenticate, authorizeRoles('Organizer'), openAttendance)
router.put('/:code/attendance', authenticate, authorizeRoles('Organizer'), saveAttendance)
router.post('/:code/attendance/finalise', authenticate, authorizeRoles('Organizer'), finaliseAttendance)
router.post('/:code/results/publish', authenticate, authorizeRoles('Organizer'), publishResults)
router.get('/:code/results', getResults)
router.get('/:code/standing', authenticate, authorizeRoles('Participant'), getStanding)
router.post('/:code/appeals', authenticate, authorizeRoles('Participant'), submitAppeal)
router.post('/:code/cancel', authenticate, authorizeRoles('Admin'), cancelEvent)
router.get('/:code', optionalAuthenticate, getEvent)
router.post('/', authenticate, authorizeRoles('Organizer'), createEvent)
router.put('/:code', authenticate, authorizeRoles('Organizer'), updateEvent)
router.patch('/:code/publication', authenticate, authorizeRoles('Organizer'), setPublication)

module.exports = router
