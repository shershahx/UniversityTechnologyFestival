const Notice = require('../Models/Notice')
const { withEntryTransaction, responseNotice } = require('../utils/entryService')
const { httpError } = require('../utils/httpError')

async function getMyNotices(req, res, next) {
  try {
    const notices = await Notice.find({ recipientId: req.user.id })
      .sort({ createdAt: -1, _id: -1 })
      .lean()
    return res.status(200).json({
      notices: notices.map(responseNotice),
      unreadCount: notices.filter((notice) => !notice.readAt).length,
      count: notices.length,
    })
  } catch (error) {
    return next(error)
  }
}

async function markNoticeRead(req, res, next) {
  try {
    const notice = await withEntryTransaction(async ({ session, now }) => {
      const record = await Notice.findById(req.params.noticeId).session(session)
      if (!record || String(record.recipientId) !== req.user.id) {
        throw httpError(404, 'Notice not found.')
      }
      if (!record.readAt) {
        record.readAt = now
        await record.save({ session })
      }
      return record
    })
    const unreadCount = await Notice.countDocuments({ recipientId: req.user.id, readAt: null })
    return res.status(200).json({ notice: responseNotice(notice), unreadCount })
  } catch (error) {
    return next(error)
  }
}

module.exports = { getMyNotices, markNoticeRead }
