const Appeal = require('../Models/Appeal')
const Entry = require('../Models/Entry')
const Evaluation = require('../Models/Evaluation')
const Event = require('../Models/Event')
const ResultPublication = require('../Models/ResultPublication')
const { withEntryTransaction, notify } = require('../utils/entryService')
const {
  audit,
  computeRankings,
  eligibleTeams,
  latestPublication,
  notifyMembers,
  publishRanking,
  responsePublication,
} = require('../utils/task3Service')
const { CRITERIA, criterionAverages } = require('../utils/resultsRules')
const { httpError } = require('../utils/httpError')
const { responseAllocation } = require('./scheduleController')

function validScores(scores, requireAll) {
  if (!scores || typeof scores !== 'object') return null
  const cleaned = {}
  for (const criterion of CRITERIA) {
    const value = scores[criterion]
    if (value === null || value === undefined || value === '') {
      if (requireAll) return null
      cleaned[criterion] = null
    } else if (Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 100) {
      cleaned[criterion] = Number(value)
    } else {
      return null
    }
  }
  return cleaned
}

async function judgeEvent(session, code, judgeId) {
  const event = await Event.findOne({ code }).session(session)
  if (!event) throw httpError(404, 'Competition not found.')
  if (!(event.judgeIds || []).some((id) => String(id) === judgeId)) {
    throw httpError(403, 'Judges may access only their assigned competitions.')
  }
  return event
}

async function getJudgeCompetitions(req, res, next) {
  try {
    const events = await Event.find({ judgeIds: req.user.id, cancelledAt: null })
      .sort({ code: 1 })
    const competitions = []
    for (const event of events) {
      const teams = event.attendanceFinalAt ? await eligibleTeams(null, event) : []
      const eligible = teams.filter((team) => team.qualified)
      const evaluations = await Evaluation.find({ eventId: event._id, judgeId: req.user.id }).lean()
      const evaluationByEntry = new Map(evaluations.map((item) => [String(item.entryId), item]))
      competitions.push({
        eventCode: event.code,
        title: event.title,
        allocation: responseAllocation(event),
        attendanceFinal: Boolean(event.attendanceFinalAt),
        resultsPublished: Boolean(event.firstResultsPublishedAt),
        eligibleTeams: eligible.map((team) => {
          const evaluation = evaluationByEntry.get(String(team.entry._id))
          const current = evaluation?.submissions?.length
            ? evaluation.submissions[evaluation.submissions.length - 1]
            : null
          return {
            entryId: String(team.entry._id),
            teamName: team.entry.teamName,
            captainName: team.entry.captainName,
            roster: team.entry.roster.map((member) => member.name),
            draftScores: evaluation?.draftScores || null,
            submittedScores: current ? current.scores : null,
            submittedAt: current ? current.submittedAt : null,
            submissionVersions: evaluation?.submissions?.length || 0,
          }
        }),
        progress: {
          eligible: eligible.length,
          submitted: eligible.filter((team) => {
            const evaluation = evaluationByEntry.get(String(team.entry._id))
            return evaluation?.submissions?.length
          }).length,
        },
      })
    }
    return res.status(200).json({ competitions })
  } catch (error) {
    return next(error)
  }
}

async function evaluationTarget(session, req) {
  const code = String(req.params.code).trim().toUpperCase()
  const event = await judgeEvent(session, code, req.user.id)
  if (event.cancelledAt) throw httpError(409, 'This event has been cancelled.')
  if (!event.attendanceFinalAt) {
    throw httpError(409, 'Evaluations open after attendance is final.')
  }
  if (event.firstResultsPublishedAt) {
    throw httpError(409, 'Results are published; evaluations are locked.')
  }
  const teams = await eligibleTeams(session, event)
  const team = teams.find((item) => String(item.entry._id) === String(req.params.entryId))
  if (!team || !team.qualified) {
    throw httpError(409, 'Scores may be submitted only for eligible teams.')
  }
  return { event, team }
}

async function saveDraft(req, res, next) {
  try {
    const scores = validScores(req.body.scores, false)
    if (!scores) throw httpError(400, 'Draft scores must be whole numbers from 0 through 100.')
    const evaluation = await withEntryTransaction(async ({ session, now }) => {
      const { event } = await evaluationTarget(session, req)
      let record = await Evaluation.findOne({
        eventId: event._id, entryId: req.params.entryId, judgeId: req.user.id,
      }).session(session)
      if (!record) {
        const [created] = await Evaluation.create([{
          eventId: event._id, eventCode: event.code,
          entryId: req.params.entryId, judgeId: req.user.id,
        }], { session })
        record = created
      }
      record.draftScores = scores
      record.draftUpdatedAt = now
      await record.save({ session })
      return record
    })
    return res.status(200).json({
      message: 'Draft saved privately.',
      draftScores: evaluation.draftScores,
    })
  } catch (error) {
    return next(error)
  }
}

async function submitEvaluation(req, res, next) {
  try {
    const scores = validScores(req.body.scores, true)
    if (!scores) {
      throw httpError(400, 'A submission requires whole scores from 0 through 100 for Design, Execution and Impact.')
    }
    const outcome = await withEntryTransaction(async ({ session, now }) => {
      const { event } = await evaluationTarget(session, req)
      let record = await Evaluation.findOne({
        eventId: event._id, entryId: req.params.entryId, judgeId: req.user.id,
      }).session(session)
      if (!record) {
        const [created] = await Evaluation.create([{
          eventId: event._id, eventCode: event.code,
          entryId: req.params.entryId, judgeId: req.user.id,
        }], { session })
        record = created
      }
      const current = record.submissions[record.submissions.length - 1]
      if (current && CRITERIA.every((criterion) => current.scores[criterion] === scores[criterion])) {
        return { record, repeated: true }
      }
      record.submissions.push({ scores, submittedAt: now })
      await record.save({ session })
      return { record, repeated: false }
    })
    return res.status(200).json({
      message: outcome.repeated ? 'Evaluation already submitted with these scores.' : 'Evaluation submitted.',
      submissionVersions: outcome.record.submissions.length,
    })
  } catch (error) {
    return next(error)
  }
}

async function publishResults(req, res, next) {
  try {
    const code = String(req.params.code).trim().toUpperCase()
    const outcome = await withEntryTransaction(async ({ session, now }) => {
      const event = await Event.findOne({ code }).session(session)
      if (!event) throw httpError(404, 'Competition not found.')
      if (String(event.ownerId) !== req.user.id) {
        throw httpError(403, 'Only the event owner may publish results.')
      }
      if (event.format !== 'Competition') throw httpError(409, 'Only competitions publish ranked results.')
      if (event.cancelledAt) throw httpError(409, 'This event has been cancelled.')
      const latest = await latestPublication(session, event._id)
      if (latest) return { publication: latest, repeated: true }
      if (!event.attendanceFinalAt) {
        throw httpError(409, 'Results can be published after attendance is final.')
      }
      const { qualified, ready, rankings } = await computeRankings(session, event)
      if (!qualified.length) {
        throw httpError(409, 'At least one team must qualify before results can be published.')
      }
      if (ready.some((item) => item.submissions.length < 3)) {
        throw httpError(409, 'Every eligible team needs three submitted evaluations before publication.')
      }
      const publication = await publishRanking(
        session, event, rankings, { id: req.user.id, name: req.user.name }, now
      )
      const memberIds = qualified.flatMap((team) => team.entry.memberIds)
      await notifyMembers(session, memberIds, {
        type: 'results_published',
        eventCode: event.code,
        teamId: null,
        teamName: '',
        entryId: null,
        message: `Results for ${event.code} have been published.`,
        reason: '',
        createdAt: now,
      })
      return { publication, repeated: false }
    })
    return res.status(200).json({
      message: outcome.repeated ? 'Results already published.' : `Results published for ${code}.`,
      publication: responsePublication(outcome.publication),
    })
  } catch (error) {
    return next(error)
  }
}

async function getResults(req, res, next) {
  try {
    const code = String(req.params.code).trim().toUpperCase()
    const event = await Event.findOne({ code, format: 'Competition' }).lean()
    if (!event || !event.published) throw httpError(404, 'Competition not found.')
    const publications = await ResultPublication.find({ eventId: event._id })
      .sort({ version: 1 }).lean()
    const requested = Number(req.query.version)
    const selected = publications.find((item) => item.version === requested)
      || publications[publications.length - 1]
      || null
    return res.status(200).json({
      eventCode: event.code,
      title: event.title,
      versions: publications.map((item) => ({
        version: item.version,
        publishedAt: item.publishedAt,
      })),
      publication: selected ? responsePublication(selected) : null,
    })
  } catch (error) {
    return next(error)
  }
}

async function getStanding(req, res, next) {
  try {
    const code = String(req.params.code).trim().toUpperCase()
    const event = await Event.findOne({ code }).lean()
    if (!event) throw httpError(404, 'Event not found.')
    const entry = await Entry.findOne({
      eventId: event._id,
      memberIds: req.user.id,
      status: { $in: ['confirmed', 'withdrawn'] },
    }).sort({ sequence: -1 }).lean()
    if (!entry) throw httpError(404, 'You have no entry in this event.')
    let standing = {
      entryId: String(entry._id),
      eventCode: event.code,
      teamName: entry.teamName || '',
      entryStatus: entry.status,
      attendanceFinal: Boolean(event.attendanceFinalAt),
      qualified: null,
      exclusionReason: '',
      rank: null,
      averages: null,
      total: null,
      publicationVersion: null,
    }
    if (event.format === 'Competition' && event.attendanceFinalAt && entry.status === 'confirmed') {
      const teams = await eligibleTeams(null, event)
      const team = teams.find((item) => String(item.entry._id) === String(entry._id))
      if (team) {
        standing.qualified = team.qualified
        standing.exclusionReason = team.reason
      }
      const latest = await ResultPublication.findOne({ eventId: event._id })
        .sort({ version: -1 }).lean()
      const row = latest?.rankings.find((item) => String(item.entryId) === String(entry._id))
      if (row) {
        standing.rank = row.rank
        standing.averages = row.averages
        standing.total = row.total
        standing.publicationVersion = latest.version
      }
    }
    return res.status(200).json({ standing })
  } catch (error) {
    return next(error)
  }
}

function responseAppeal(appeal) {
  return {
    id: String(appeal._id),
    eventCode: appeal.eventCode,
    entryId: String(appeal.entryId),
    teamName: appeal.teamName,
    captainId: String(appeal.captainId),
    criterion: appeal.criterion,
    grounds: appeal.grounds,
    submittedAt: appeal.submittedAt,
    status: appeal.status,
    ruling: appeal.ruling
      ? {
        at: appeal.ruling.at,
        reasons: appeal.ruling.reasons,
        certifiedScore: appeal.ruling.certifiedScore,
        rankingVersionReviewed: appeal.ruling.rankingVersionReviewed,
        resultingPublicationVersion: appeal.ruling.resultingPublicationVersion,
      }
      : null,
  }
}

async function submitAppeal(req, res, next) {
  try {
    const code = String(req.params.code).trim().toUpperCase()
    const criterion = String(req.body.criterion || '')
    const grounds = typeof req.body.grounds === 'string' ? req.body.grounds.trim() : ''
    if (!CRITERIA.includes(criterion)) throw httpError(400, 'Choose one criterion to challenge.')
    if (!grounds) throw httpError(400, 'Written grounds are required.')
    const outcome = await withEntryTransaction(async ({ session, now }) => {
      const event = await Event.findOne({ code, format: 'Competition' }).session(session)
      if (!event) throw httpError(404, 'Competition not found.')
      if (!event.firstResultsPublishedAt) {
        throw httpError(409, 'Appeals open at first publication of results.')
      }
      const closesAt = new Date(event.firstResultsPublishedAt).getTime() + 18 * 60 * 60 * 1000
      if (now.getTime() >= closesAt) {
        throw httpError(409, 'The appeal window has closed.')
      }
      const latest = await latestPublication(session, event._id)
      const row = latest?.rankings.find(
        (item) => String(item.captainId) === req.user.id
      )
      if (!row) {
        throw httpError(403, 'Only the recorded captain of a ranked team may appeal.')
      }
      const existing = await Appeal.findOne({ entryId: row.entryId }).session(session)
      if (existing) {
        if (existing.criterion === criterion && existing.grounds === grounds) {
          return { appeal: existing, repeated: true }
        }
        throw httpError(409, 'A team may challenge one criterion once per competition.')
      }
      const [appeal] = await Appeal.create([{
        eventId: event._id,
        eventCode: event.code,
        entryId: row.entryId,
        teamName: row.teamName,
        captainId: req.user.id,
        criterion,
        grounds,
        submittedAt: now,
      }], { session })
      await audit(session, {
        category: 'ruling', action: 'appeal_submitted', event, entryId: row.entryId,
        actor: { id: req.user.id, name: req.user.name }, now,
        before: null,
        after: { criterion, grounds, rankingVersion: latest.version },
      })
      return { appeal, repeated: false }
    })
    return res.status(outcome.repeated ? 200 : 201).json({
      message: outcome.repeated ? 'Appeal already recorded.' : 'Appeal submitted.',
      appeal: responseAppeal(outcome.appeal),
    })
  } catch (error) {
    if (error.code === 11000) {
      return next(httpError(409, 'A team may challenge one criterion once per competition.'))
    }
    return next(error)
  }
}

async function listAppeals(req, res, next) {
  try {
    const filter = {}
    if (req.query.eventCode) filter.eventCode = String(req.query.eventCode).trim().toUpperCase()
    if (req.query.status) filter.status = String(req.query.status)
    const appeals = await Appeal.find(filter).sort({ submittedAt: 1, _id: 1 }).lean()
    const enriched = []
    for (const appeal of appeals) {
      const latest = await ResultPublication.findOne({ eventId: appeal.eventId })
        .sort({ version: -1 }).lean()
      const row = latest?.rankings.find((item) => String(item.entryId) === String(appeal.entryId))
      enriched.push({
        ...responseAppeal(appeal),
        currentRankingVersion: latest ? latest.version : null,
        currentRank: row ? row.rank : null,
        currentAverages: row ? row.averages : null,
        currentTotal: row ? row.total : null,
      })
    }
    return res.status(200).json({ appeals: enriched, count: enriched.length })
  } catch (error) {
    return next(error)
  }
}

async function ruleAppeal(req, res, next) {
  try {
    const decision = String(req.body.decision || '')
    const reasons = typeof req.body.reasons === 'string' ? req.body.reasons.trim() : ''
    const reviewedVersion = Number(req.body.rankingVersionReviewed)
    const certifiedScore = req.body.certifiedScore === undefined || req.body.certifiedScore === null
      ? null
      : Number(req.body.certifiedScore)
    if (!['accepted', 'rejected'].includes(decision)) {
      throw httpError(400, 'Decision must be accepted or rejected.')
    }
    if (!reasons) throw httpError(400, 'Reasons are required for a ruling.')
    if (decision === 'accepted'
      && (!Number.isInteger(certifiedScore) || certifiedScore < 0 || certifiedScore > 100)) {
      throw httpError(400, 'Acceptance requires a certified whole score from 0 through 100.')
    }
    const outcome = await withEntryTransaction(async ({ session, now }) => {
      const appeal = await Appeal.findById(req.params.appealId).session(session)
      if (!appeal) throw httpError(404, 'Appeal not found.')
      if (appeal.status !== 'pending') {
        const same = appeal.status === decision
          && appeal.ruling.reasons === reasons
          && (decision === 'rejected' || appeal.ruling.certifiedScore === certifiedScore)
        if (same) return { appeal, repeated: true }
        throw httpError(409, 'This appeal has already been ruled on.')
      }
      const event = await Event.findById(appeal.eventId).session(session)
      const latest = await latestPublication(session, event._id)
      if (!latest || reviewedVersion !== latest.version) {
        return {
          conflict: true,
          message: 'This decision is based on a superseded ranking. Review the current version and rule again.',
          currentRankingVersion: latest ? latest.version : null,
        }
      }
      const beforeRow = latest.rankings.find(
        (item) => String(item.entryId) === String(appeal.entryId)
      )
      let publication = null
      if (decision === 'accepted') {
        const { rankings } = await computeRankings(session, event)
        const currentRow = rankings.find((item) => item.entryId === String(appeal.entryId))
        // Compare against the unrounded disputed average.
        const evaluations = await Evaluation.find({ eventId: event._id, entryId: appeal.entryId })
          .session(session).lean()
        const submissions = evaluations
          .filter((item) => item.submissions.length)
          .map((item) => item.submissions[item.submissions.length - 1])
        const { certifiedOverrides } = require('../utils/task3Service')
        const overrides = (await certifiedOverrides(session, event._id)).get(String(appeal.entryId)) || {}
        const averages = criterionAverages(submissions, overrides)
        if (certifiedScore === averages[appeal.criterion]) {
          throw httpError(400, 'The certified score must differ from the disputed average.')
        }
        appeal.status = 'accepted'
        appeal.ruling = {
          byId: req.user.id,
          at: now,
          reasons,
          certifiedScore,
          rankingVersionReviewed: reviewedVersion,
          resultingPublicationVersion: null,
        }
        await appeal.save({ session })
        const recomputed = await computeRankings(session, event)
        publication = await publishRanking(
          session, event, recomputed.rankings, { id: req.user.id, name: req.user.name }, now
        )
        appeal.ruling.resultingPublicationVersion = publication.version
        await appeal.save({ session })
        void currentRow
      } else {
        appeal.status = 'rejected'
        appeal.ruling = {
          byId: req.user.id,
          at: now,
          reasons,
          certifiedScore: null,
          rankingVersionReviewed: reviewedVersion,
          resultingPublicationVersion: null,
        }
        await appeal.save({ session })
      }
      await audit(session, {
        category: 'ruling',
        action: decision === 'accepted' ? 'appeal_accepted' : 'appeal_rejected',
        event, entryId: appeal.entryId,
        actor: { id: req.user.id, name: req.user.name }, now,
        before: beforeRow
          ? { rank: beforeRow.rank, averages: beforeRow.averages, total: beforeRow.total, version: latest.version }
          : null,
        after: {
          decision,
          reasons,
          certifiedScore: decision === 'accepted' ? certifiedScore : null,
          resultingPublicationVersion: publication ? publication.version : null,
        },
      })
      // Notify the appellant and every member whose rank or displayed
      // score changed.
      const recipients = new Set([String(appeal.captainId)])
      if (publication) {
        const beforeByEntry = new Map(latest.rankings.map((row) => [String(row.entryId), row]))
        for (const row of publication.rankings) {
          const before = beforeByEntry.get(String(row.entryId))
          if (!before || before.rank !== row.rank || before.total !== row.total
            || CRITERIA.some((criterion) => before.averages[criterion] !== row.averages[criterion])) {
            for (const memberId of row.memberIds) recipients.add(String(memberId))
          }
        }
      }
      await notify(session, [...recipients].map((recipientId) => ({
        recipientId,
        type: 'appeal_ruled',
        eventCode: event.code,
        teamId: null,
        teamName: appeal.teamName,
        entryId: appeal.entryId,
        message: decision === 'accepted'
          ? `An appeal in ${event.code} was accepted and a new ranking (version ${publication.version}) has been published.`
          : `The appeal for team ${appeal.teamName} in ${event.code} was rejected. The ranking is unchanged.`,
        reason: reasons,
        createdAt: now,
      })))
      return { appeal, publication, repeated: false }
    })
    if (outcome.conflict) return res.status(409).json(outcome)
    return res.status(200).json({
      message: outcome.repeated
        ? 'Ruling already recorded.'
        : `Appeal ${decision}.`,
      appeal: responseAppeal(outcome.appeal),
      publication: outcome.publication ? responsePublication(outcome.publication) : null,
    })
  } catch (error) {
    return next(error)
  }
}

module.exports = {
  getJudgeCompetitions,
  saveDraft,
  submitEvaluation,
  publishResults,
  getResults,
  getStanding,
  submitAppeal,
  listAppeals,
  ruleAppeal,
}
