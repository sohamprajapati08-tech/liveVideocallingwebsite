# SP CONNECT

**SP CONNECT** is a browser-based live video conferencing platform built with React, Express.js, Socket.IO, SQLite/PostgreSQL, and LiveKit SFU (WebRTC). Anyone can create or join public or protected video rooms using only a display name and a random room code or invitation link—no mobile number, SIM card, OTP, or mandatory guest login required.

> **Network requirement:** A reachable internet connection or local/private network is required for signaling and media delivery. Camera, microphone, and screen capture require browser permissions and a secure context (HTTPS in production, or `http://localhost` during local development).

---

## Features

- **Guest-first access:** Create or join rooms instantly with a display name and high-entropy random room code (`XXXX-XXXX-XXXX`, ~59.5 bits of entropy).
- **LiveKit SFU WebRTC media:** Adaptive streaming, dynacast, simulcast, Opus audio (DTX/RED, echo cancellation, noise suppression), VP8/H.264/VP9 video codecs, and configurable STUN/TURN (`ICE_SERVERS_JSON`).
- **Pre-join check:** Optional live camera and microphone preview before joining a room, public-room warning, password prompt, lock/capacity feedback, and waiting-room state.
- **Responsive video layouts:** Adaptive grid (`1` full-width, `2` two-column, `3–4` 2×2 grid, `5+` responsive auto-fit grid), Active Speaker focus view with filmstrip, and prominent Screen Share stage with full-screen viewing.
- **Screen sharing:** Browser Screen Capture API through LiveKit SDK (entire screen, application window, browser tab, or mobile screen where supported by the browser/OS) with permission-denial and termination handling.
- **Device controls:** Mic mute/unmute, camera on/off, front/rear camera switching (mobile `facingMode` fallback + `enumerateDevices` cycling), and automatic reconnection handling.
- **Participants sidebar & host moderation:** Real-time mic/camera/share/connection quality indicators, waiting-room approval/denial (instant Socket.IO + safe fallback polling), room lock, per-participant mute & permissions (Audio/Video/Screen Share), default room permissions, remove participant, and end-room-for-all with confirmation.
- **Shareable invites & QR codes:** One-click invite link copy, room code copy, native Web Share API where supported, and live QR code generation for mobile joining.
- **Abuse reporting & admin dashboard:** Separate HttpOnly-cookie admin authentication at `/admin` with live Socket.IO updates, KPI metrics, server health (DB latency, LiveKit SFU status/rooms, CPU/memory, HTTPS/token TTL), 7-day Rooms vs Joins chart with legend, searchable/filterable room history, active participant removal, and abuse reports with internal admin notes.
- **Security:** Backend-only LiveKit API secrets, short-lived LiveKit JWT tokens, bcrypt password hashing, SHA-256 hashed session tokens, Zod validation, route-specific rate limits, strict CORS allow-listing, Helmet security headers/CSP, HTTPS enforcement, optional built-in HMAC or Cloudflare Turnstile CAPTCHA, and public-room warnings.
- **Privacy:** Camera and microphone streams are never permanently recorded or stored in the database.

---

## Project Structure

```text
sp-connect/
  frontend/
    index.html
    vite.config.js
    src/
      api.js
      App.jsx
      main.jsx
      components/     # Logo, ToastStack, CaptchaField, InviteModal, ReportModal, ConfirmModal, ParticipantTile, ParticipantsSidebar
      pages/          # HomePage, RoomPage (PreJoin + WaitingView), ConferenceRoom, AdminPage
      styles/         # tokens, global, home, room, admin, app
  backend/
    app.js            # Express app wiring, security middleware, webhooks, static dist serving
    server.js         # HTTP + Socket.IO server startup, graceful shutdown
    socket.js         # Live stats, authenticated room/waiting/admin Socket.IO channels
    scripts/dev.js    # Concurrent backend + Vite dev launcher
  config/
    env.js            # Typed environment configuration and startup validation
    livekit.yaml      # Self-hosted LiveKit SFU reference config
  database/
    index.js          # SQLite (Node.js built-in node:sqlite) & PostgreSQL adapter
    schema.sqlite.sql
    schema.postgres.sql
    migrate.js
    seedAdmin.js
  middleware/         # auth, errorHandler, rateLimit, security, validate
  models/             # user, room, participant, roomEvent, session, waitingRoom, abuseReport, admin
  routes/             # stats, health, captcha, room, moderation, abuse, admin, webhook
  services/           # livekit, room, admin, captcha, cleanup, stats
  public/             # favicon.svg, manifest.webmanifest, og-banner.svg
  tests/
    api.test.js       # Automated Node.js test suite
  docker-compose.yml
  .env.example
  package.json
  README.md
```

---

## Windows 11 Installation Guide

### 1. Prerequisites

- **Node.js 22.5 or newer** (LTS recommended — Node.js 24 is fully supported). Check with `node -v`.
- **One LiveKit SFU option** for real audio/video calling:
  - **Option A — LiveKit Cloud** (easiest, includes global TLS + TURN).
  - **Option B — Native `livekit-server.exe` on Windows 11** (no Docker required).
  - **Option C — Docker Desktop** using the included `docker-compose.yml`.

### 2. Install dependencies and configure `.env`

Open PowerShell inside this project folder:

```powershell
npm install
Copy-Item .env.example .env
```

Generate strong secrets (run each command and paste into `.env`):

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Set in `.env`:
- `SESSION_SECRET` — generated random string
- `CAPTCHA_HMAC_SECRET` — generated random string
- `ADMIN_USERNAME` and `ADMIN_PASSWORD` (at least 10 characters; strong passphrase recommended)
- `LIVEKIT_URL`, `LIVEKIT_HTTP_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` (matching whichever LiveKit option you choose below)

> Never commit `.env` or place secrets in `VITE_*` frontend variables.

### 3. Start LiveKit SFU (choose one)

- **Option A: LiveKit Cloud**
  1. Create a project at https://cloud.livekit.io/.
  2. Set `LIVEKIT_URL=wss://<your-project>.livekit.cloud`, `LIVEKIT_HTTP_URL=https://<your-project>.livekit.cloud`, and copy your API key and secret into `.env`.

- **Option B: Native Windows binary (no Docker)**
  1. Download the latest Windows release archive (`livekit_*_windows_amd64.zip`) from https://github.com/livekit/livekit/releases and extract `livekit-server.exe`.
  2. For quick local testing on your machine:
     ```powershell
     .\livekit-server.exe --dev
     ```
     (Development keys are printed in the terminal; put them into `.env` with `LIVEKIT_URL=ws://127.0.0.1:7880` and `LIVEKIT_HTTP_URL=http://127.0.0.1:7880`.)

- **Option C: Docker Desktop**
  ```powershell
  docker compose up -d livekit
  docker compose ps
  ```
  Ensure `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` in `.env` match your LiveKit config. If testing across devices on your LAN, allow TCP `7880–7881` and UDP `50000–50200` through Windows Firewall.

### 4. Initialize database, admin user, and run

```powershell
npm run db:migrate
npm run db:seed-admin
npm run dev
```

- Frontend dev server: `http://localhost:5173`
- Backend API & Socket.IO: `http://localhost:4000`
- Admin dashboard: `http://localhost:5173/admin`
- SQLite database file: `database/sp-connect.sqlite` (created automatically; git-ignored)

If LiveKit credentials are not configured yet, the app still starts with a warning so you can test room creation, invitations, waiting rooms, moderation, abuse reports, and the admin dashboard. Real video/audio media requires a reachable LiveKit SFU.

### Optional CAPTCHA

Set `ENABLE_CAPTCHA=true` in `.env`.
- `CAPTCHA_PROVIDER=builtin` uses zero-dependency HMAC-signed arithmetic challenges.
- `CAPTCHA_PROVIDER=turnstile` integrates Cloudflare Turnstile (`TURNSTILE_SITE_KEY` public, `TURNSTILE_SECRET_KEY` backend-only).

---

## Testing Instructions

### Automated API & security tests

```powershell
npm test
npm run build
```

The test suite verifies:
- Input validation, cryptographically random room codes, and capacity enforcement (`409` when full)
- Session authorization (`401` without valid room token, `403` when guests call host endpoints)
- Host moderation: permission updates, mute, participant removal (revokes session), room end (`410` on later joins)
- Password protection (`401` on wrong password), room lock (`423`), and atomic waiting-room claim protection against replay/races
- Abuse reporting, separate admin `HttpOnly` cookie authentication, dashboard metrics, room search, and admin report notes
- Public health/stats endpoints, stale empty-room cleanup, and built-in HMAC CAPTCHA helper

### Manual end-to-end verification

1. Start LiveKit SFU and run `npm run dev`.
2. Create a room in Browser Window A and copy the invitation link (or scan the QR code from a mobile device over HTTPS).
3. Join from Browser Window B (or Incognito) with a different display name.
4. Confirm audio/video permissions work, remote tiles appear with accurate mic/camera badges, and speaking indicators highlight the active speaker.
5. Toggle mute/unmute, camera on/off, camera flip (on devices with 2+ cameras), Gallery view, Active Speaker view, and full-screen tile viewing.
6. Start and stop screen sharing, including terminating via the browser's native stop-sharing bar, and test denying permission.
7. Enable the waiting room from Host Controls, join from Window C, approve/deny in Window A, and verify instant admission.
8. Test muting, revoking Audio/Video/Screen Share permissions, removing a participant, locking the room, and ending the room for all.
9. Submit an abuse report with details, sign in at `/admin`, verify KPIs, server health, Daily Activity chart, room search, report notes, and real-time updates.

---

## Production Deployment Guide

1. **HTTPS & reverse proxy:** Deploy behind Nginx, Caddy, Cloudflare, or a cloud load balancer terminating TLS and forwarding `X-Forwarded-Proto`. Set:
   - `NODE_ENV=production`
   - `REQUIRE_HTTPS=true`
   - `TRUST_PROXY=1` (exact hop count)
   - `APP_URL=https://your-domain.example`
   - `PUBLIC_API_URL=https://your-domain.example`
   - `ALLOWED_ORIGINS=https://your-domain.example`
2. **PostgreSQL database:** Set `DB_CLIENT=postgres`, a strong `DATABASE_URL`, and `PG_SSL=true` when required by your managed provider. Schema migrations run automatically on startup.
3. **Production LiveKit SFU + TURN:** Use LiveKit Cloud or a TLS-enabled self-hosted LiveKit cluster with STUN/TURN configured for restrictive firewalls and mobile carriers. Set `LIVEKIT_URL=wss://...` and `LIVEKIT_HTTP_URL=https://...` (or your internal service URL). Configure the LiveKit webhook endpoint `https://your-domain.example/api/webhooks/livekit` for automatic participant departure sync.
4. **Secrets & limits:** Generate unique values for `SESSION_SECRET`, `CAPTCHA_HMAC_SECRET`, `ADMIN_PASSWORD`, and LiveKit credentials. Tune `DEFAULT_MAX_PARTICIPANTS`, `ABSOLUTE_MAX_PARTICIPANTS`, `LIVEKIT_TOKEN_TTL_SECONDS`, and rate limits to match your SFU capacity.
5. **Build and run:**
   ```powershell
   npm ci
   npm run build
   npm start
   ```
   Or deploy with `docker compose up -d --build` after configuring `.env`, TLS, DNS, and firewall ports (`7880/tcp`, `7881/tcp`, `50000-50200/udp`, and TURN ports as needed).
6. **Monitoring & backups:** Probe `/api/health` externally, monitor `/api/admin/health`, schedule PostgreSQL backups, and review abuse reports regularly.

---

## API Reference Outline

- `GET /api/health` — Public minimal health check (DB + LiveKit reachability).
- `GET /api/stats` — Public live participant/room statistics.
- `GET /api/captcha/config`, `GET /api/captcha/challenge` — Optional CAPTCHA configuration & challenge.
- `POST /api/rooms` — Create room & host session (`X-Room-Session` token).
- `GET /api/rooms/:roomCode` — Public room metadata.
- `POST /api/rooms/:roomCode/join` — Join room (`200 admitted` or `202 waiting`).
- `POST /api/rooms/:roomCode/waiting/:requestId/claim` — Atomic waiting-room status check & token claim.
- `GET /api/rooms/:roomCode/state` — Authenticated participant directory & waiting queue.
- `POST /api/rooms/:roomCode/token` — Refresh short-lived LiveKit JWT token.
- `POST /api/rooms/:roomCode/leave` — Clean participant departure.
- `PATCH /api/rooms/:roomCode/settings` — Host-only lock, waiting room, defaults, capacity.
- `GET /api/rooms/:roomCode/waiting`, `POST /api/rooms/:roomCode/waiting/:requestId/:decision` — Host waiting-room queue.
- `POST /api/rooms/:roomCode/participants/:identity/mute` — Host mute request (enforced via LiveKit SFU when connected).
- `PATCH /api/rooms/:roomCode/participants/:identity/permissions` — Host Audio/Video/Screen Share permissions.
- `POST /api/rooms/:roomCode/participants/:identity/remove` — Host participant removal.
- `POST /api/rooms/:roomCode/end` — Host end room for everyone.
- `POST /api/abuse-reports` — Submit abuse report.
- `POST /api/admin/login`, `POST /api/admin/logout`, `GET /api/admin/me` — Separate admin authentication (`HttpOnly` cookie).
- `GET /api/admin/dashboard`, `GET /api/admin/health`, `GET /api/admin/rooms`, `GET /api/admin/reports`, `GET /api/admin/rooms/:roomId/details`, `POST /api/admin/rooms/:roomId/end`, `POST /api/admin/rooms/:roomId/participants/:identity/remove`, `PATCH /api/admin/reports/:reportId` — Admin operations.
- `POST /api/webhooks/livekit` — Signed LiveKit SFU webhook receiver.
