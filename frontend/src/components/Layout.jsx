import { useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useFestival } from '../data/AppContext'
import { formatDateTime } from '../data/rules'

const baseLinks = [
  { label: 'Home', to: '/' },
  { label: 'Events', to: '/events' },
  { label: 'Program', to: '/program' },
  { label: 'Results', to: '/results' },
]

function linksForRole(role) {
  if (role === 'Participant') return [...baseLinks,
    { label: 'Dashboard', to: '/participant-dashboard' },
    { label: 'Invitations', to: '/invitations' },
    { label: 'My Entries', to: '/my-entries' },
    { label: 'My Schedule', to: '/my-schedule' },
    { label: 'Notices', to: '/notices', badge: 'unread' },
    { label: 'My Profile', to: '/my-profile' }]
  if (role === 'Organizer') return [...baseLinks, { label: 'Organizer Dashboard', to: '/organizer-dashboard' }, { label: 'Manage Events', to: '/manage-events' }]
  if (role === 'Admin') return [...baseLinks, { label: 'Admin Dashboard', to: '/admin-dashboard' }, { label: 'Venues', to: '/admin/venues' }, { label: 'Payments', to: '/admin/payments' }, { label: 'Appeals', to: '/admin/appeals' }, { label: 'Reports', to: '/admin/reports' }, { label: 'Users', to: '/users' }]
  if (role === 'Judge') return [...baseLinks, { label: 'Judging', to: '/judging' }]
  return baseLinks
}

export function AppLayout() {
  const { data, user, signOut, notice, setNotice, say } = useFestival()
  const [menuOpen, setMenuOpen] = useState(false)
  const navigate = useNavigate()
  const location = useLocation()
  const links = linksForRole(user?.role)

  async function handleSignOut() {
    try { await signOut() }
    catch (error) { say(error.message, 'error') }
    finally { setMenuOpen(false); navigate('/') }
  }

  return (
    <div className="app-shell">
      <header className="site-header">
        <div className="header-inner">
          <Link className="brand" to="/" aria-label="University Technology Festival home">
            <span className="brand-mark">UTF</span>
            <span className="brand-copy"><strong>University Technology Festival</strong><small>Ideas into impact · {data.festival.profileId}</small></span>
          </Link>
          {user?.role === 'Participant' && <NavLink to="/my-teams" className={({ isActive }) => isActive ? 'nav-link nav-teams active' : 'nav-link nav-teams'}>My Teams</NavLink>}
          <button className="menu-toggle" type="button" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>{menuOpen ? 'Close' : 'Menu'}</button>
          <nav className={`primary-nav ${menuOpen ? 'is-open' : ''}`} aria-label="Main navigation">
            {links.map((link) => <NavLink key={link.to} to={link.to} end={link.to === '/'} onClick={() => setMenuOpen(false)} className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>{link.label}{link.badge === 'unread' && data.unreadCount > 0 && <span className="nav-badge" aria-label={`${data.unreadCount} unread notices`}>{data.unreadCount}</span>}</NavLink>)}
            {!user && <><NavLink to="/register" onClick={() => setMenuOpen(false)} className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>Register</NavLink><NavLink to="/sign-in" onClick={() => setMenuOpen(false)} className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>Sign In</NavLink></>}
          </nav>
          <div className="account-area">
            {user ? <><span className="account-name">{user.name}<small>{user.role}</small></span><button className="button button-small button-quiet" type="button" onClick={handleSignOut}>Sign Out</button></> : <Link className="button button-small button-dark" to="/sign-in" state={{ from: location.pathname }}>Sign In</Link>}
          </div>
        </div>
      </header>
      {notice && <div className={`notice notice-${notice.type}`} role="status"><span>{notice.message}</span><button type="button" aria-label="Dismiss message" onClick={() => setNotice(null)}>×</button></div>}
      <main className="page-frame"><Outlet /></main>
      <footer className="site-footer"><span>{data.festival.title}</span><span>Stored festival time · {formatDateTime(data.festival.clock)}</span><span>Pakistan Standard Time · UTC+05:00</span></footer>
    </div>
  )
}
