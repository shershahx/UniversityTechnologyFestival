import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { festivalService } from '../services/festivalService'

const AppContext = createContext(null)

export function AppProvider({ children, service = festivalService }) {
  const [data, setData] = useState(null)
  const [userId, setUserId] = useState(() => service.loadSession())
  const [notice, setNotice] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reloadVersion, setReloadVersion] = useState(0)
  const user = data?.users.find((item) => item.id === userId) || null

  useEffect(() => {
    let active = true
    Promise.resolve().then(() => service.loadState()).then((initialData) => {
      if (!active) return
      setData(initialData)
      const resolvedUserId = initialData.sessionUserId || service.loadSession()
      setUserId(initialData.users.some((item) => item.id === resolvedUserId) ? resolvedUserId : '')
      setLoadError('')
    }).catch((error) => {
      if (active) setLoadError(error.message || 'The festival data could not be loaded.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [service, reloadVersion])

  useEffect(() => { if (data) service.persistState(data) }, [data, service])
  useEffect(() => { service.persistSession(userId) }, [userId, service])

  const retryLoad = useCallback(() => {
    setLoading(true)
    setLoadError('')
    setReloadVersion((version) => version + 1)
  }, [])

  const say = useCallback((message, type = 'success') => {
    setNotice({ message, type, key: Date.now() })
  }, [])

  const signIn = useCallback(async (email, password) => {
    const found = await service.signIn(data, email, password)
    const refreshedData = await service.loadState()
    setData(refreshedData)
    setUserId(found.id)
    return found
  }, [data, service])

  const signOut = useCallback(async () => {
    try { await service.signOut() }
    finally { setUserId('') }
  }, [service])

  const registerParticipant = useCallback(async (values) => {
    const result = await service.registerParticipant(data, values)
    setData(result.data)
    setUserId(result.user.id)
    return result.user
  }, [data, service])

  const saveProfile = useCallback(async (values) => {
    setData(await service.saveProfile(data, user, values))
  }, [data, service, user])

  const createEvent = useCallback(async (values) => {
    setData(await service.createEvent(data, user, values))
  }, [data, service, user])

  const saveEvent = useCallback(async (eventId, values) => {
    setData(await service.saveEvent(data, user, eventId, values))
  }, [data, service, user])

  const publishEvent = useCallback(async (eventId, published) => {
    setData(await service.setEventPublication(data, user, eventId, published))
  }, [data, service, user])

  const saveFestival = useCallback(async (values) => {
    setData(await service.saveFestival(data, user, values))
  }, [data, service, user])

  const advanceClock = useCallback(async (clock) => {
    setData(await service.advanceClock(data, user, clock))
  }, [data, service, user])

  const createUser = useCallback(async (values) => {
    setData(await service.createUser(data, user, values))
  }, [data, service, user])

  const formTeam = useCallback(async (eventCode, name) => {
    setData(await service.formTeam(data, user, eventCode, name))
  }, [data, service, user])

  const inviteToTeam = useCallback(async (teamId, email) => {
    setData(await service.inviteToTeam(data, user, teamId, email))
  }, [data, service, user])

  const revokeInvitation = useCallback(async (invitationId) => {
    setData(await service.revokeInvitation(data, user, invitationId))
  }, [data, service, user])

  const acceptInvitation = useCallback(async (invitationId) => {
    setData(await service.acceptInvitation(data, user, invitationId))
  }, [data, service, user])

  const declineInvitation = useCallback(async (invitationId) => {
    setData(await service.declineInvitation(data, user, invitationId))
  }, [data, service, user])

  const leaveTeam = useCallback(async (teamId) => {
    setData(await service.leaveTeam(data, user, teamId))
  }, [data, service, user])

  const transferCaptaincy = useCallback(async (teamId, memberId) => {
    setData(await service.transferCaptaincy(data, user, teamId, memberId))
  }, [data, service, user])

  const requestWorkshopEntry = useCallback(async (eventId) => {
    setData(await service.requestWorkshopEntry(data, user, eventId))
  }, [data, service, user])

  const enterTeam = useCallback(async (teamId) => {
    setData(await service.enterTeam(data, user, teamId))
  }, [data, service, user])

  const withdrawEntry = useCallback(async (entryId, reason = '') => {
    setData(await service.withdrawEntry(data, user, entryId, reason))
  }, [data, service, user])

  const markNoticeRead = useCallback(async (noticeId) => {
    setData(await service.markNoticeRead(data, user, noticeId))
  }, [data, service, user])

  const loadClaims = useCallback(async (eventCode) => {
    return service.loadClaims(data, user, eventCode)
  }, [data, service, user])

  const createVenue = useCallback(async (values) => {
    setData(await service.createVenue(data, user, values))
  }, [data, service, user])

  const updateVenue = useCallback(async (venueId, values) => {
    setData(await service.updateVenue(data, user, venueId, values))
  }, [data, service, user])

  const loadProgram = useCallback(async () => service.loadProgram(data), [data, service])

  const loadAllocation = useCallback(async (eventCode) => {
    return service.loadAllocation(data, user, eventCode)
  }, [data, service, user])

  const allocateEvent = useCallback(async (eventCode, values) => {
    const result = await service.allocateEvent(data, user, eventCode, values)
    setData(result.data)
    return result
  }, [data, service, user])

  const loadJudges = useCallback(async () => service.loadJudges(data), [data, service])

  const assignJudges = useCallback(async (eventCode, judgeIds) => {
    setData(await service.assignJudges(data, user, eventCode, judgeIds))
  }, [data, service, user])

  const loadAttendance = useCallback(async (eventCode) => {
    return service.loadAttendance(data, user, eventCode)
  }, [data, service, user])

  const openAttendance = useCallback(async (eventCode) => {
    const result = await service.openAttendance(data, user, eventCode)
    setData(result.data)
    return result.attendance
  }, [data, service, user])

  const saveAttendance = useCallback(async (eventCode, decisions) => {
    const result = await service.saveAttendance(data, user, eventCode, decisions)
    setData(result.data)
    return result.attendance
  }, [data, service, user])

  const finaliseAttendance = useCallback(async (eventCode) => {
    const result = await service.finaliseAttendance(data, user, eventCode)
    setData(result.data)
    return result.attendance
  }, [data, service, user])

  const submitPayment = useCallback(async (entryId, reference) => {
    setData(await service.submitPayment(data, user, entryId, reference))
  }, [data, service, user])

  const loadPayments = useCallback(async (filters) => {
    return service.loadPayments(data, user, filters)
  }, [data, service, user])

  const decidePayment = useCallback(async (paymentId, decision, reason) => {
    setData(await service.decidePayment(data, user, paymentId, decision, reason))
  }, [data, service, user])

  const payRefundInstallment = useCallback(async (entryId, transactionId, amount) => {
    setData(await service.payRefundInstallment(data, user, entryId, transactionId, amount))
  }, [data, service, user])

  const statementLookup = useCallback(async (query) => {
    return service.statementLookup(data, user, query)
  }, [data, service, user])

  const financialReport = useCallback(async (filters) => {
    return service.financialReport(data, user, filters)
  }, [data, service, user])

  const cancelEvent = useCallback(async (eventCode) => {
    setData(await service.cancelEvent(data, user, eventCode))
  }, [data, service, user])

  const auditTrace = useCallback(async (filters) => {
    return service.auditTrace(data, user, filters)
  }, [data, service, user])

  const saveDraft = useCallback(async (eventCode, entryId, scores) => {
    setData(await service.saveDraft(data, user, eventCode, entryId, scores))
  }, [data, service, user])

  const submitEvaluation = useCallback(async (eventCode, entryId, scores) => {
    setData(await service.submitEvaluation(data, user, eventCode, entryId, scores))
  }, [data, service, user])

  const publishResults = useCallback(async (eventCode) => {
    const result = await service.publishResults(data, user, eventCode)
    setData(result.data)
    return result.publication
  }, [data, service, user])

  const loadResults = useCallback(async (eventCode, version) => {
    return service.loadResults(data, eventCode, version)
  }, [data, service])

  const submitAppeal = useCallback(async (eventCode, criterion, grounds) => {
    setData(await service.submitAppeal(data, user, eventCode, criterion, grounds))
  }, [data, service, user])

  const loadAppeals = useCallback(async (filters) => {
    return service.loadAppeals(data, user, filters)
  }, [data, service, user])

  const ruleAppeal = useCallback(async (appealId, values) => {
    setData(await service.ruleAppeal(data, user, appealId, values))
  }, [data, service, user])

  const value = useMemo(() => ({
    data, user, notice, setNotice, say, signIn, signOut, registerParticipant,
    saveProfile, createEvent, saveEvent, publishEvent, saveFestival,
    advanceClock, createUser, formTeam, inviteToTeam, revokeInvitation,
    acceptInvitation, declineInvitation, leaveTeam, transferCaptaincy,
    requestWorkshopEntry, enterTeam, withdrawEntry, markNoticeRead, loadClaims,
    createVenue, updateVenue, loadProgram, loadAllocation, allocateEvent,
    loadJudges, assignJudges, loadAttendance, openAttendance, saveAttendance,
    finaliseAttendance, submitPayment, loadPayments, decidePayment,
    payRefundInstallment, statementLookup, financialReport, cancelEvent,
    auditTrace, saveDraft, submitEvaluation, publishResults, loadResults,
    submitAppeal, loadAppeals, ruleAppeal,
  }), [data, user, notice, say, signIn, signOut, registerParticipant, saveProfile, createEvent, saveEvent, publishEvent, saveFestival, advanceClock, createUser, formTeam, inviteToTeam, revokeInvitation, acceptInvitation, declineInvitation, leaveTeam, transferCaptaincy, requestWorkshopEntry, enterTeam, withdrawEntry, markNoticeRead, loadClaims, createVenue, updateVenue, loadProgram, loadAllocation, allocateEvent, loadJudges, assignJudges, loadAttendance, openAttendance, saveAttendance, finaliseAttendance, submitPayment, loadPayments, decidePayment, payRefundInstallment, statementLookup, financialReport, cancelEvent, auditTrace, saveDraft, submitEvaluation, publishResults, loadResults, submitAppeal, loadAppeals, ruleAppeal])

  if (loading) return <main className="connection-screen"><div className="connection-card"><p className="eyebrow">University Technology Festival</p><h1>Loading the programme</h1><p>Connecting to the festival service…</p></div></main>
  if (loadError || !data) return <main className="connection-screen"><div className="connection-card"><p className="eyebrow">Festival service</p><h1>Unable to load the programme</h1><p>{loadError || 'The service did not return festival data.'}</p><button className="button button-rust" type="button" onClick={retryLoad}>Try Again</button><small>For a local-only preview, set VITE_DATA_SOURCE=mock.</small></div></main>

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

// This module exposes a provider and its hook; neither is a rendered component.
// oxlint-disable-next-line react/only-export-components
export function useFestival() {
  const context = useContext(AppContext)
  if (!context) throw new Error('useFestival must be used inside AppProvider.')
  return context
}
