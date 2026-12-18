# University Technology Festival frontend

React + Vite frontend for the festival. By default it connects to the Express API at `http://localhost:3000/api`. The UI uses an async service adapter so API calls and response mapping stay outside the page components.

## Run with the backend

Configure the backend’s local environment (`MONGODB_URI`, `ACCESS_TOKEN_SECRET`, and the seed account values), then start and seed it from `backend/`:

```sh
npm run seed
npm run dev
```

Start Vite from `frontend/` in a second terminal:

```sh
npm install
npm run dev
```

The default API URL is `http://localhost:3000/api`. Override it with `VITE_API_URL` if needed. Configure the backend’s `FRONTEND_URL` to include the frontend origin; the backend defaults to `http://localhost:5173`.

Use `npm run build` and `npm run lint` from `frontend/`. Run the backend rule tests with `npm test` from `backend/`.

## Local-only mock mode

To run the frontend without MongoDB/API access, create `frontend/.env.local` containing:

```dotenv
VITE_DATA_SOURCE=mock
```

Mock events, accounts and sessions are stored in browser `localStorage`. Clear site data for a fresh seeded state. Mock passwords are only for frontend preview and are not production authentication.

## Backend-seeded accounts

The backend seed script reads admin and organizer names, emails and passwords from its local environment. An optional judge account can also be seeded. Use those configured credentials when signing into API mode; they are intentionally not duplicated in this documentation.
