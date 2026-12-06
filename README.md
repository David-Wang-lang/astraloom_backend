# AstraLoom careers API

Node.js API for the AstraLoom careers site and recruitment dashboard. It uses PostgreSQL, Prisma, and the routes the existing React app already calls.

## What you need

- Node.js 22 or newer
- PostgreSQL 17, either the local Homebrew server or Docker

The frontend in `../astraloom-front` proxies `/api` to `http://127.0.0.1:4000`. Port 5000 is left alone because macOS AirPlay Receiver often listens there.

## Local setup (macOS or Windows)

```bash
cd astraloom-back
npm install
cp .env.example .env
```

Fill in `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in `.env`. Each secret needs at least 32 characters. The admin password needs at least 10.

### Database

Homebrew PostgreSQL, already listening on port 5432:

```bash
createdb astraloom
```

Use this URL:

```text
postgresql://YOUR_OS_USER@127.0.0.1:5432/astraloom
```

Docker, if you do not want to use the local server. The compose file publishes port **5433** so it does not collide with Homebrew:

```bash
docker compose up -d
```

```text
postgresql://astraloom:astraloom@127.0.0.1:5433/astraloom
```

On Windows, run the same commands in PowerShell from this folder. Docker Desktop must be running.

### Migrate, seed, and run

```bash
npx prisma migrate deploy
npm run seed
npm run dev
```

`npm run seed` creates departments, recruitment sources, the recruitment email setting, and the first super admin. It does not reset an existing admin password unless `ADMIN_RESET_PASSWORD=true`.

The site is `http://127.0.0.1:5173`. Admin sign-in is `http://127.0.0.1:5173/admin`.

Open roles are created in the dashboard. Nothing is fabricated on the careers page.

### Tests and checks

```bash
npm test
npm run typecheck
```

Tests use the database `astraloom_test` on `127.0.0.1:5432`. Create it once with `createdb astraloom_test`.

### Inspect the database

```bash
psql "postgresql://YOUR_OS_USER@127.0.0.1:5432/astraloom"
```

Useful checks: `\dt`, `SELECT email, role FROM "User";`, `SELECT reference, status FROM "Application";`.

## Troubleshooting

- **Password authentication failed.** The Homebrew superuser usually has no password. The Docker URL uses `astraloom` / `astraloom` on port 5433.
- **Port 5432 already in use.** Keep Homebrew and point `DATABASE_URL` at it, or stop it before starting Docker on 5432. This compose file uses 5433 on purpose.
- **Port 4000 already in use.** Change `PORT` and the Vite `VITE_API_PROXY` together. Do not use 5000 on macOS while AirPlay Receiver is on; Control Center binds that port.
- **Migration failed.** Read the Prisma error. Do not run `prisma migrate reset` against a database you need to keep. Fix the SQL or restore a backup.
- **Could not reach the server.** Start this API before the frontend. The Vite terminal should show the proxy target `127.0.0.1:5000`.
- **Email buttons have nowhere to send.** Set `RECRUITMENT_EMAIL` and run `npm run seed`, or change it later with `PATCH /api/admin/settings`.

## Email

`EMAIL_PROVIDER=disabled` is the normal local setting. Candidates can still open a prefilled Gmail, Outlook, or mail-app message after they apply. The API does not send that message and does not read their mailbox. Mark a confirmation as received in the applicant drawer after it arrives in the recruitment inbox.

Mailbox sync, threaded replies, and interview scheduling are not in this version. See `../docs/IMPLEMENTATION_PLAN.md`.
