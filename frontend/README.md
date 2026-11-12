# BRIDGE Frontend

React single-page app for **BRIDGE**, the learning-gap analyzer for MATATAG Grade 6 English.
Teachers build and publish assessments, upload ZipGrade CSV results, view competency
dashboards, and generate AI-assisted intervention recommendations. Administrators
oversee their school and manage the competency list.

**Stack:** React 19 · Vite · React Router 7 · Tailwind CSS 4 · Recharts · lucide-react

## Getting started

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
```

The backend (see `../backend/README.md`) must be running. By default the app talks to
`http://localhost:3000/api`. To point it elsewhere (for example your deployed backend),
create `frontend/.env`:

```
VITE_API_URL=https://your-backend.example.com/api
```

`VITE_API_URL` is baked in at **build time**, so set it in your hosting provider's
environment settings *before* running `npm run build`. The backend's `CLIENT_URL` must
be set to this site's address, otherwise the browser blocks the requests (CORS).

## Scripts

| Command           | What it does                                  |
| ----------------- | --------------------------------------------- |
| `npm run dev`     | Start the dev server with hot reload          |
| `npm run build`   | Production build into `dist/`                 |
| `npm run preview` | Serve the production build locally            |
| `npm run lint`    | Run ESLint (should report no problems)        |

## Project layout

```
src/
├── App.jsx                 Routes, auth guard, teacher/admin layouts
├── services/api.js         Every backend call; token refresh + session expiry
├── utils/                  Shared helpers (password policy is mirrored from the backend)
└── components/
    ├── pages/              One file per screen (Landing, LogIn, Dashboard, Upload, ...)
    ├── modals/             Sidebars and the question builder
    └── shared/             Reusable pieces (e.g. markdown rendering of AI output)
```

## How authentication works

- Login is two steps: password, then a 6-digit code emailed to the user.
- The API layer keeps a short-lived access token plus a refresh token in `localStorage`
  and silently refreshes on a `401`. If the session cannot be refreshed, the user is
  returned to the login page with a "session expired" notice.
- Routes under `/teacher` and `/admin` are guarded by role in `App.jsx`. The backend
  enforces the same rules independently, so the guard is a convenience, not security.
- Pages other than the landing, login and sign-up screens are code-split and load on demand.
