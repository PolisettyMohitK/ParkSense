# ParkSense

**Every bay, live.** ParkSense shows which parking bays are free, lets drivers book the exact
one they want, and gives the people running the site one place to see and manage it all.

[Open the app](https://parksense-7am.pages.dev) and press *Try it as a driver* or *Try it as an
operator*. No account needed: the demo runs in your browser with sample data.

![ParkSense home page: a 3D car park with free bays lit green and taken bays lit red](frontend/public/home/share.jpg)

Designed and built by Mohit Polisetty.

## What it does

**For drivers**
- Find a place on the city map, with free bays and prices as they are now
- Pick the exact bay on a 3D plan, choose the hours and see the price
- Show the pass at the gate, watch the cost while parked, pay and keep the receipt

**For the people running the site**
- Live map: every bay as it is, with cars arriving and leaving
- Gate: scan or type a code and get one clear answer; let walk-ins in with one press
- Camera check: take a photo of the car park and every bay is read at once, in the browser
- Site survey: walk an empty plot with a phone and get a measured plan with bays
- Dashboard and analytics: what is free, what came in today, when it gets busy
- Sites, zones, bays, devices, vehicles and people, with separate rights for admins, managers
  and drivers

![The operator dashboard](frontend/public/home/desk-dark.webp)

Payments are simulated. No money moves.

## How it is built

```
Browser (React + TS) ─┐
                      ├── REST/WS ──> Spring Boot backend ──JPA──> MySQL 8.4
Mobile (Expo / RN) ───┘                      ▲
                    occupancy events from CAMERA / SENSOR / MANUAL / QR / PHOTO
```

| Folder | What is in it |
|---|---|
| `backend/` | Java 21, Spring Boot 3.2: domain, REST API, JWT security, WebSocket, analytics. The source of truth |
| `frontend/` | React 18, TypeScript, Vite, MUI, Redux Toolkit, TanStack Query, three.js, Recharts |
| `mobile/` | Expo (React Native): driver and manager app, secure token storage, biometric lock |
| `vision-service/` | Python, OpenCV: bay reading, bay proposals and the site survey |
| `infrastructure/` | Docker and nginx |
| `docs/` | Architecture, camera method, survey, database, API, design language, changelog |

Things worth a look:
- **Reading a photo without a model to download** (`frontend/src/vision/`): each bay is
  straightened and measured against the bare ground of the same picture. 334 of 336 bays right
  on test pictures it had never seen, all of them computer-made. See
  [camera-algorithm.md](docs/architecture/camera-algorithm.md).
- **The 3D plan** (`frontend/src/three/`): any set of bays becomes a lot, and cars find their own
  way in and out. Built in code, no 3D files.
- **The demo** (`frontend/src/demo/`): the backend's booking, pricing and occupancy rules running
  in the browser, so the whole app can be tried without a server.
- **Occupancy is a log**: every change is an event from a camera, sensor or person. Bay status and
  stays follow from it, and the same event sent twice counts once.

## Quick start (development)

Prerequisites: JDK 21, Maven, Node 18+, Docker.

1. **Secrets**: `cp .env.example .env` (used by Docker Compose; edit the values as needed).
2. **Database**
   ```bash
   docker compose up -d mysql
   ```
3. **Backend** (must run on JDK 21 — Lombok does not support newer JDKs)
   ```bash
   cd backend
   JAVA_HOME=$(/usr/libexec/java_home -v 21) mvn spring-boot:run   # macOS
   # Homebrew JDK: export JAVA_HOME=$(brew --prefix openjdk@21)/libexec/openjdk.jdk/Contents/Home
   ```
   Runs on `http://localhost:8080` (profile `dev`), seeds demo data, Swagger at
   `/swagger-ui.html`.
4. **Frontend**
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
   Runs on `http://localhost:5173` and proxies `/api` + `/ws` to the backend. The demo works
   without the backend.

5. **Vision service (optional — camera algorithm)**
   ```bash
   cd vision-service
   python -m venv .venv && .venv/bin/pip install -r requirements.txt
   JWT_SECRET=change-me-dev-secret-please-rotate-in-production-0123456789 \
     PARKING_PASSWORD=manager123 \
     .venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8001
   ```
   `JWT_SECRET` must match the backend's (`app.jwt.secret` in the active profile).
   `--host 0.0.0.0` lets the mobile app reach it over your LAN. Then, with the
   backend running:
   ```bash
   .venv/bin/python scripts/demo_pipeline.py --occupied A06,A08 --push
   ```
   See `docs/architecture/camera-algorithm.md`.

6. **Mobile app (Expo Go)**
   ```bash
   cd mobile
   npm install
   npm start
   ```
   Scan the QR with Expo Go (phone on the same Wi-Fi). The API URL is auto-detected
   from the dev host. See `mobile/README.md`.

### Demo logins

| Role | Email | Password | Can do |
|---|---|---|---|
| Admin | `admin@parking.dev` | `admin123` | Everything |
| Manager | `manager@parking.dev` | `manager123` | Zones, spaces, devices, occupancy, analytics |
| User | `user@parking.dev` | `user123` | View zones/map, book own reservations, manage own vehicles |

## Troubleshooting

**`Unable to determine Dialect without JDBC metadata`**
This means the backend could not connect to MySQL — it is a connection problem, not a
config problem. Check the database is actually up:

```bash
docker compose up -d mysql          # start it
docker ps                            # parking-mysql should be (healthy)
```

Make sure **Docker Desktop is running** before starting the backend (the container will
not start if the daemon is off). Also confirm nothing else owns port 3306:

```bash
lsof -nP -iTCP:3306 -sTCP:LISTEN
```

> On macOS, if Homebrew MySQL is running it will occupy port 3306. Stop it with
> `brew services stop mysql` so the Docker container can use the port.

## Production (Docker)

```bash
cp .env.example .env   # once; secrets live here, not in the compose file
docker compose up --build
```
- Frontend: `http://localhost:8081` (nginx; proxies `/api`, `/ws` and `/vision`)
- Backend: `http://localhost:8080`, profile `prod` (env-driven config, Flyway migrations)
- Vision: `http://localhost:8001`

For the hosted setup (Aiven MySQL + Render + Cloudflare Pages), see
`docs/deployment.md`.

## Documentation

- `docs/deployment.md` — Aiven + Render + Cloudflare Pages deployment
- `docs/architecture/system-architecture.md`
- `docs/architecture/camera-algorithm.md` — slot proposal + occupancy detection
- `docs/database/er-diagram.md`
- `docs/api/api-specification.md` — endpoints + role matrix
- `docs/CHANGELOG.md` — running build log
- `docs/architecture/site-survey.md` — measuring a plot and laying out bays
- `docs/design/stark-minimal.md` — design language and components

## Credits

Map data © OpenStreetMap contributors. Fonts: Inter and JetBrains Mono (SIL Open Font License).
