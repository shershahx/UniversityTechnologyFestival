import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useFestival } from '../data/AppContext'
import { Field, FormError, PageHeading, SelectField, RestrictionPanel } from '../components/UI'

const initialForm = { name: '', email: '', password: '', role: 'Organizer', university: '' }

export default function Users() {
  const { data, user, createUser, say } = useFestival()
  const [form, setForm] = useState(initialForm)
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [error, setError] = useState('')
  if (!user || user.role !== 'Admin') return <><PageHeading eyebrow="Festival control" title="Users" /><RestrictionPanel>Administrator access is required to search accounts or create organizers and judges.</RestrictionPanel></>
  const query = search.trim().toLocaleLowerCase()
  const listed = data.users.filter((item) => (!roleFilter || item.role === roleFilter) && (!query || item.name.toLocaleLowerCase().includes(query) || item.email.toLocaleLowerCase().includes(query))).sort((a, b) => a.name.localeCompare(b.name))
  async function submit(event) {
    event.preventDefault()
    try { await createUser(form); setForm(initialForm); setError(''); say(`${form.role} account created.`) }
    catch (reason) { setError(reason.message) }
  }
  return <><PageHeading eyebrow="Festival control" title="Users" description="Search accounts by name or email. Public registration creates participant accounts only." action={<Link className="button button-outline" to="/admin-dashboard">Admin Dashboard</Link>} />
    <div className="users-layout"><section className="form-card create-user-card"><div className="form-card-heading"><div><p className="eyebrow">Account administration</p><h2>Create User</h2></div></div><form className="form-stack" onSubmit={submit}><Field label="Name" name="user-name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /><Field label="Email" name="user-email" type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} required /><Field label="Password" name="user-password" type="password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} required /><SelectField label="Role" name="user-role" value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })} options={[{ value: 'Organizer', label: 'Organizer' }, { value: 'Judge', label: 'Judge' }]} /><Field label="University" name="user-university" value={form.university} onChange={(event) => setForm({ ...form, university: event.target.value })} required /><FormError>{error}</FormError><button className="button button-rust" type="submit">Create User</button></form></section>
      <section className="users-directory"><div className="directory-heading"><div><p className="eyebrow">Accounts</p><h2>User directory</h2></div><span className="directory-count">{listed.length} / {data.users.length}</span></div><div className="filter-panel directory-filters"><label className="field search-field" htmlFor="user-search"><span className="field-label">Search name or email</span><input id="user-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search users" /></label><SelectField label="Role" name="role-filter" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)} options={[{ value: '', label: 'All roles' }, ...['Participant', 'Organizer', 'Judge', 'Admin'].map((role) => ({ value: role, label: role }))]} /></div><div className="user-list">{listed.map((item) => <article className="user-row" key={item.id}><span className="user-avatar">{item.name.split(' ').slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</span><div className="user-identity"><strong>{item.name}</strong><span>{item.email}</span><small>{item.university || 'University not provided'}</small></div><span className={`role-pill role-${item.role.toLowerCase()}`}>{item.role}</span></article>)}{!listed.length && <div className="empty-state"><h3>No accounts match</h3><p>Change the search or role filter.</p></div>}</div></section></div>
  </>
}
