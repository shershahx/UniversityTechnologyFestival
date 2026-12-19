# University Technology Festival — API

Node.js + Express API backed by MongoDB. All routes are under `/api`.
Authenticated routes expect `Authorization: Bearer <token>` from
`POST /api/auth/login`. Roles: Participant, Organizer, Admin, Judge.
The server enforces permissions and computes outcomes; record times use
the festival clock. Errors return `{ "message": "..." }` with a suitable
HTTP status. Allocation conflicts also return `conflicts`,
`currentAllocation` and `allocationVersion`; a stale appeal ruling
returns `currentRankingVersion`.

### Idempotency

Mutating authenticated requests may include an `Idempotency-Key` header (up to
200 characters). The key is scoped to the authenticated user, HTTP method and
route, and the request body/query is fingerprinted. A completed retry with the
same key and identical request replays the original status and response and
sets `Idempotency-Replayed: true`; side effects and notifications are not run
again. Reusing a key with a different request is rejected with `409`. A
concurrent retry while the first request is still processing also returns
`409` and may be retried with the same key. Requests without the header retain
the existing natural-key and version/conflict behavior.

## Auth and profile

| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| POST | `/auth/register` | Public | Register a participant (name, email, password, university, division A/B/C). |
| POST | `/auth/login` | Public | Sign in; returns access token and user. |
| POST | `/auth/logout` | Any | Sign out; invalidates prior tokens. |
| GET | `/auth/me` | Any | Current user. |
| GET | `/users/me` | Any | Own profile. |
| PUT | `/users/me` | Participant | Update own name and university. |
| GET | `/users` | Admin | List accounts. |
| POST | `/users` | Admin | Create an Organizer or Judge account. |
| GET | `/users/judges` | Organizer | Judge directory for assignment. |

## Festival

| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| GET | `/festival` | Public | Festival title, first date and clock. |
| PUT | `/festival` | Admin | Configure title and first date (dates lock after first publication). |
| PATCH | `/festival/clock` | Admin | Advance the festival clock; crossed closings expire invitations and waiting entries. |
| GET | `/festival/dashboard` | Admin | Account and event counts. |

## Events and programme

| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| GET | `/events` | Public | Published catalogue with search, format/state filters, sorting, pagination; includes occupancy, vacancies, queue size, allocation and cancellation state. |
| GET | `/events/deadlines` | Public | Next three published events to close. |
| GET | `/events/program` | Public | Three-day programme: scheduled sessions, unscheduled published events, cancelled record; filter with `?day=` and `?venue=`. |
| GET | `/events/:code` | Public/owner | Event detail with remaining places; drafts only for Admin or owner. |
| GET | `/events/mine` | Organizer | Own events. |
| GET | `/events/mine/stats` | Organizer | Own-event counts by state. |
| GET | `/events/admin` | Admin | All events, paginated. |
| POST | `/events` | Organizer | Create a draft event. |
| PUT | `/events/:code` | Organizer (owner) | Edit an event within the editing rules. |
| PATCH | `/events/:code/publication` | Organizer (owner) | Publish or unpublish before opening. |
| GET | `/events/:code/claims` | Organizer (owner) | Capacity, occupancy, vacancies, queue, ordered claims, rosters, blocking members. |

## Venues and allocation

| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| GET | `/venues` | Public | Venues (unique code, name, seats). |
| POST | `/venues` | Admin | Create a venue. |
| PUT | `/venues/:venueId` | Admin | Edit a venue; seat reduction must preserve existing allocations. |
| GET | `/events/:code/allocation` | Organizer (owner) | Current allocation, version, judges, attendance and cancellation state. |
| POST | `/events/:code/allocation` | Organizer (owner) | Allocate or move: `{ venueCode, day, start, end, version }`. Sessions run 09:00–18:00 on the hour or half hour on a festival day. A stale `version` is rejected with the current allocation; conflicts identify affected records. |
| PUT | `/events/:code/judges` | Organizer (owner) | Assign three distinct judges: `{ judgeIds }`. Fixed after the first submitted evaluation. |
| POST | `/events/:code/cancel` | Admin | Cancel a published event until attendance opens; releases venue, judges and entries, makes verified payments fully refundable. Repeat is a no-op. |

## Teams, invitations, entries, notices

| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| POST | `/teams` | Participant | Form a team: `{ eventCode, name }`; caller becomes captain. |
| GET | `/teams/mine` | Participant | Own teams by competition code with roster, invitations and registration status. |
| POST | `/teams/:teamId/invitations` | Participant (captain) | Invite by email: `{ email }`. |
| POST | `/teams/:teamId/leave` | Participant | Leave an unlocked team (captain transfers first). |
| POST | `/teams/:teamId/transfer-captaincy` | Participant (captain) | Transfer leadership: `{ memberId }`. |
| POST | `/teams/:teamId/enter` | Participant (captain) | Enter the team (3–5 accepted members). |
| GET | `/invitations/received` | Participant | Invitations received with outcomes. |
| GET | `/invitations/sent` | Participant | Invitations sent with outcomes. |
| POST | `/invitations/:invitationId/revoke` | Participant (captain) | Revoke an outstanding invitation. |
| POST | `/invitations/:invitationId/accept` | Participant (recipient) | Accept an invitation. |
| POST | `/invitations/:invitationId/decline` | Participant (recipient) | Decline an invitation. |
| POST | `/entries/workshop/:code` | Participant | Request a workshop place or join its waiting list. |
| GET | `/entries/mine` | Participant | Entry history, allowance, statements, attendance and team standing. |
| POST | `/entries/:entryId/withdraw` | Entrant/captain/owner | Withdraw before registration closes; owner gives `{ reason }`. |
| GET | `/notices/mine` | Participant | Dated notices with unread count. |
| POST | `/notices/:noticeId/read` | Participant | Mark one notice read. |

## Payments, refunds, reports

| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| POST | `/entries/:entryId/payments` | Participant (entrant/captain) | Simulated payment of the entire outstanding balance: `{ reference }`. References are unique after trimming and ignoring case. |
| GET | `/admin/payments` | Admin | Payments; filter `?status=` and `?eventCode=`. Flags payments verified before cancellation vs pending at cancellation. |
| POST | `/admin/payments/:paymentId/verify` | Admin | Verify a pending payment. Repeat is a no-op. |
| POST | `/admin/payments/:paymentId/reject` | Admin | Reject with `{ reason }`. Repeat is a no-op. |
| POST | `/admin/entries/:entryId/refund-installments` | Admin | Pay a refund installment: `{ transactionId, amount }`; transaction IDs are distinct and amounts cannot exceed the unpaid entitlement. |
| GET | `/admin/statement` | Admin | Statement history by `?entryId=` or `?reference=`. |
| GET | `/admin/reports` | Admin | Entry counts by status, verified receipts, refunds paid/outstanding, net cash retained; filter jointly with `?organizerId=` and `?eventCode=`. |
| GET | `/admin/audit` | Admin | Trace allocations, payments, cancellations and rulings; filter `?eventCode=` and `?category=`. Actor, festival time, before-and-after values; automated actions are System. |

## Attendance, judging, results, appeals

| Method | Path | Role | Purpose |
| --- | --- | --- | --- |
| GET | `/events/:code/attendance` | Organizer (owner) | Confirmed roster, decisions and settled status per entry. |
| POST | `/events/:code/attendance/open` | Organizer (owner) | Open attendance after registration closes for a scheduled event; fixes venue, session and roster. |
| PUT | `/events/:code/attendance` | Organizer (owner) | Save decisions: `{ decisions: [{ entryId, userId, present }] }`. Only fully settled entries may be marked present. |
| POST | `/events/:code/attendance/finalise` | Organizer (owner) | Make attendance final once every confirmed member has a decision. |
| GET | `/judge/competitions` | Judge | Assigned competitions, session details, eligible teams, own drafts/submissions and progress. |
| PUT | `/judge/competitions/:code/entries/:entryId/draft` | Judge | Save a private draft: `{ scores: { design, execution, impact } }`. |
| POST | `/judge/competitions/:code/entries/:entryId/submit` | Judge | Submit whole scores 0–100 for all three criteria; revisions before publication preserve versions. |
| POST | `/events/:code/results/publish` | Organizer (owner) | Publish the ranking once every eligible team has three evaluations and at least one team qualifies. |
| GET | `/events/:code/results` | Public | Publication versions and ranking; select with `?version=`. |
| GET | `/events/:code/standing` | Participant | Own qualification/exclusion reason, rank, criterion averages and score. |
| POST | `/events/:code/appeals` | Participant (ranked captain) | Challenge one criterion once: `{ criterion, grounds }`, within 18 festival hours of first publication. |
| GET | `/admin/appeals` | Admin | Appeals with current ranking version, rank and averages; filter `?eventCode=` and `?status=`. |
| POST | `/admin/appeals/:appealId/rule` | Admin | Rule once: `{ decision, reasons, certifiedScore, rankingVersionReviewed }`. Acceptance publishes a new ranking version. |
