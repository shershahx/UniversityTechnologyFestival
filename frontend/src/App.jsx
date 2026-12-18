import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AppProvider } from './data/AppContext'
import { AppLayout } from './components/Layout'
import { apiFestivalService } from './services/apiFestivalService'
import { festivalService } from './services/festivalService'
import AdminDashboard from './pages/AdminDashboard'
import EventClaims from './pages/EventClaims'
import Invitations from './pages/Invitations'
import MyEntries from './pages/MyEntries'
import MyTeams from './pages/MyTeams'
import Notices from './pages/Notices'
import EventDetails from './pages/EventDetails'
import EventManagement from './pages/EventManagement'
import Events from './pages/Events'
import Home from './pages/Home'
import MyProfile from './pages/MyProfile'
import OrganizerDashboard from './pages/OrganizerDashboard'
import ParticipantDashboard from './pages/ParticipantDashboard'
import Register from './pages/Register'
import Signin from './pages/Signin'
import Users from './pages/Users'
import './App.css'

const activeService = import.meta.env.VITE_DATA_SOURCE === 'mock' ? festivalService : apiFestivalService

function NotFound() {
  return <section className="not-found"><p className="eyebrow">Page not found</p><h1>That page is off the programme.</h1><a className="button button-rust" href="/">Return Home</a></section>
}

export default function App() {
  return <BrowserRouter><AppProvider service={activeService}><Routes><Route element={<AppLayout />}>
    <Route index element={<Home />} />
    <Route path="events" element={<Events />} />
    <Route path="events/:code" element={<EventDetails />} />
    <Route path="sign-in" element={<Signin />} />
    <Route path="register" element={<Register />} />
    <Route path="participant-dashboard" element={<ParticipantDashboard />} />
    <Route path="my-teams" element={<MyTeams />} />
    <Route path="invitations" element={<Invitations />} />
    <Route path="my-entries" element={<MyEntries />} />
    <Route path="notices" element={<Notices />} />
    <Route path="my-profile" element={<MyProfile />} />
    <Route path="organizer-dashboard" element={<OrganizerDashboard />} />
    <Route path="manage-events" element={<EventManagement />} />
    <Route path="manage-events/:code/claims" element={<EventClaims />} />
    <Route path="admin-dashboard" element={<AdminDashboard />} />
    <Route path="users" element={<Users />} />
    <Route path="*" element={<NotFound />} />
  </Route></Routes></AppProvider></BrowserRouter>
}
