import { useState } from 'react'
import { useFestival } from '../data/AppContext'
import { Field, FormError, PageHeading, RestrictionPanel } from '../components/UI'

function ProfileEditor({ user, saveProfile, say }) {
  const [values, setValues] = useState({ name: user.name, university: user.university })
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    try { await saveProfile(values); setError(''); say('Profile saved.') }
    catch (reason) { setError(reason.message) }
  }
  return <div className="profile-layout"><div className="identity-card"><span className="identity-initials">{user.name.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</span><h2>{user.name}</h2><p>{user.email}</p><span className="role-pill">Participant · Division {user.division}</span></div><form className="form-card form-stack" onSubmit={submit}><Field label="Name" name="name" value={values.name} onChange={(event) => setValues({ ...values, name: event.target.value })} required /><Field label="University" name="university" value={values.university} onChange={(event) => setValues({ ...values, university: event.target.value })} required /><Field label="Email" name="profile-email" value={user.email} readOnly hint="Email is managed as a unique sign-in identity." /><Field label="Academic division" name="profile-division" value={user.division} readOnly /><FormError>{error}</FormError><button className="button button-rust" type="submit">Save</button></form></div>
}

export default function MyProfile() {
  const { user, saveProfile, say } = useFestival()
  return <><PageHeading eyebrow="Participant space" title="My Profile" description="Update your name and university. Your account email and academic division are read-only." />{!user || user.role !== 'Participant' ? <RestrictionPanel>Only signed-in participants can access this profile.</RestrictionPanel> : <ProfileEditor key={user.id} user={user} saveProfile={saveProfile} say={say} />}</>
}
