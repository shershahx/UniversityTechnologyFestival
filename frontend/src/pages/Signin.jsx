import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useFestival } from '../data/AppContext'
import { Field, FormError, PageHeading } from '../components/UI'

const mockMode = import.meta.env.VITE_DATA_SOURCE === 'mock'

export default function Signin() {
  const { signIn } = useFestival()
  const [values, setValues] = useState({ email: '', password: '' })
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const location = useLocation()
  async function submit(event) {
    event.preventDefault()
    try {
      const user = await signIn(values.email, values.password)
      const home = { Participant: '/participant-dashboard', Organizer: '/organizer-dashboard', Admin: '/admin-dashboard', Judge: '/judging' }
      navigate(location.state?.from || home[user.role])
    } catch (reason) { setError(reason.message) }
  }
  return <section className="auth-layout"><div className="auth-aside"><p className="eyebrow">Your festival, your next step</p><h2>Welcome back.</h2><p>Sign in to explore your programme, manage your events or coordinate the festival.</p><span className="auth-aside-note">Pakistan time · UTC+05:00</span></div><div className="auth-form-wrap"><PageHeading eyebrow="Account access" title="Sign In" description="Use your registered email and password." /><form className="form-stack" onSubmit={submit}><Field label="Email" name="email" type="email" value={values.email} onChange={(event) => setValues({ ...values, email: event.target.value })} required /><Field label="Password" name="password" type="password" value={values.password} onChange={(event) => setValues({ ...values, password: event.target.value })} required /><FormError>{error}</FormError><button className="button button-rust button-wide" type="submit">Sign In</button><p className="form-footnote">New to the festival? <Link to="/register">Register as a participant</Link>.</p>{mockMode ? <details className="demo-access"><summary>Demo access for local preview</summary><p>Use <code>festival123</code> for the seeded accounts.</p><ul><li>Admin: admin@utf.edu.pk</li><li>Organizer: hamza@utf.edu.pk</li><li>Organizer: sana@utf.edu.pk</li><li>Judge: judge@utf.edu.pk</li><li>Judge: judge2@utf.edu.pk</li><li>Judge: judge3@utf.edu.pk</li><li>Participant: maham@student.edu.pk</li></ul></details> : <p className="demo-access">Use the credentials configured for your backend account.</p>}</form></div></section>
}
