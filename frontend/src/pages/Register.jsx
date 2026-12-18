import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useFestival } from '../data/AppContext'
import { Field, FormError, PageHeading, SelectField } from '../components/UI'

export default function Register() {
  const { registerParticipant } = useFestival()
  const navigate = useNavigate()
  const [values, setValues] = useState({ name: '', email: '', password: '', university: '', division: 'A' })
  const [error, setError] = useState('')
  function change(event) { setValues((current) => ({ ...current, [event.target.name]: event.target.value })) }
  async function submit(event) {
    event.preventDefault()
    try { await registerParticipant(values); navigate('/participant-dashboard') }
    catch (reason) { setError(reason.message) }
  }
  return <section className="auth-layout register-layout"><div className="auth-aside"><p className="eyebrow">Join the programme</p><h2>Make room for a new idea.</h2><p>Create a participant account to discover sessions, keep track of your details and register for open events.</p><span className="auth-aside-note">Participant accounts only</span></div><div className="auth-form-wrap"><PageHeading eyebrow="Participant account" title="Register" description="Fields marked with an asterisk are required." /><form className="form-stack two-col-form" onSubmit={submit}><Field label="Name" name="name" value={values.name} onChange={change} required /><Field label="Email" name="email" type="email" value={values.email} onChange={change} required /><Field label="Password" name="password" type="password" value={values.password} onChange={change} required hint="Choose a password for this local demo account." /><Field label="University" name="university" value={values.university} onChange={change} required /><SelectField label="Academic division" name="division" value={values.division} onChange={change} required options={[{ value: 'A', label: 'A' }, { value: 'B', label: 'B' }, { value: 'C', label: 'C' }]} /><div className="form-span"><FormError>{error}</FormError><button className="button button-rust button-wide" type="submit">Register</button></div></form></div></section>
}
