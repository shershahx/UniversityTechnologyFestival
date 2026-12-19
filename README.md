# University Technology Festival

A full-stack MERN application for managing a three-day university technology festival.

The application supports public event discovery, participant registration, competition teams, waiting lists, event scheduling, venues, payments, refunds, attendance, judges, evaluations, results, appeals, reports, and audit history.

## Technology

- Frontend: React, Vite, JSX, React Router
- Backend: Node.js, Express
- Database: MongoDB with Mongoose
- Authentication: JWT-based authentication
- API communication: REST
- Time zone: Pakistan Standard Time, UTC+05:00
- Monetary currency: Pakistani Rupees
- Roles:
  - Administrator
  - Organizer
  - Participant
  - Judge

## Project structure

```text
UniversityTechnologyFestival/
├── backend/
│   ├── Controller/
│   ├── Middleware/
│   ├── Models/
│   ├── Routes/
│   ├── scripts/
│   ├── test/
│   ├── utils/
│   ├── Connection.js
│   └── server.js
├── frontend/
│   ├── public/
│   └── src/
│       ├── components/
│       ├── data/
│       ├── pages/
│       └── services/
├── API Documentation.md
├── Credentials.md
└── README.md
