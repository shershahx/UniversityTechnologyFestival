import { useState } from 'react'
import { useFestival } from '../data/AppContext'
import { formatInstant } from '../data/rules'
import { EmptyState, FormError, PageHeading, RestrictionPanel } from '../components/UI'

function NoticeRow({ notice }) {
  const { markNoticeRead, say } = useFestival()
  const [error, setError] = useState('')
  async function markRead() {
    try { await markNoticeRead(notice.id); setError('') }
    catch (reason) { setError(reason.message); say(reason.message, 'error') }
  }
  return <article className={`record-row notice-row ${notice.readAt ? 'is-read' : 'is-unread'}`}>
    <div className="record-main">
      <span className="event-code">{notice.eventCode || 'Festival'}</span>
      <strong>{notice.message}</strong>
      <small>
        {formatInstant(notice.createdAt)}
        {notice.teamName ? ` · Team ${notice.teamName}` : ''}
        {notice.entryId ? ` · Entry ${notice.entryId}` : ''}
        {notice.readAt ? ' · Read' : ' · Unread'}
      </small>
      <FormError>{error}</FormError>
    </div>
    {!notice.readAt && <div className="record-actions">
      <button className="button button-outline button-small" type="button" onClick={markRead}>Mark as read</button>
    </div>}
  </article>
}

export default function Notices() {
  const { data, user } = useFestival()
  if (!user || user.role !== 'Participant') {
    return <><PageHeading eyebrow="Participant space" title="Notices" />
      <RestrictionPanel>Sign in with a participant account to see your notices.</RestrictionPanel></>
  }
  return <>
    <PageHeading eyebrow="Participant space" title="Notices"
      description={`${data.unreadCount} unread ${data.unreadCount === 1 ? 'notice' : 'notices'}. Decisions, promotions, withdrawals, expiries and invitation updates appear here.`} />
    {data.notices.length
      ? <div className="record-list">{data.notices.map((notice) => <NoticeRow key={notice.id} notice={notice} />)}</div>
      : <EmptyState title="No notices yet" detail="Entry decisions and invitation updates will appear here." />}
  </>
}
