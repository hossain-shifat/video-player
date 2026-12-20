# FLUX setup guide

Everything you need to install, run and configure FLUX. For a tour of what FLUX can do, see the [README](./README.md).

## Contents

- [Requirements](#requirements)
- [Run with the launcher](#run-with-the-launcher)
- [Run with Docker](#run-with-docker)
- [First run](#first-run)
- [Configuration](#configuration)
- [Commands](#commands)
- [Architecture](#architecture)
- [API overview](#api-overview)

## Requirements

| Tool | Version | Notes |
|---|---|---|
| Node.js | 20.19 or newer | Only for the launcher. The Docker image uses Node 24 |
| FFmpeg and ffprobe | Recent stable | On your `PATH` (already included in the Docker image) |
| GPU or Intel iGPU | Optional | For hardware transcoding (QSV, VAAPI, NVENC) |

Optional API keys unlock more features: TMDB (strongly recommended), OMDb, SubSource, YouTube, Google OAuth, Firebase, and Resend or SMTP.

Check your machine at any time with a read-only report:

```bash
node flux.js doctor
```

## Run with the launcher

```bash
git clone https://github.com/hossain-shifat/video-player.git
cd video-player

npm run dev        # development with live reload (API and web)
npm start          # production, builds the web app if needed
```

The launcher installs dependencies, prepares the SQLite database, builds the web app when needed and starts everything. Steps are skipped when nothing changed.

While `npm run dev` is running, type `rs` + Enter to restart the server, `rw` + Enter to restart the web app, or `r` + Enter for both.

## Run with Docker

**1. Point FLUX at your media.** Open `docker-compose.yml` and replace `/path/to/your/media` with the folder that holds your library:

```yaml
services:
  flux:
    build: .
    container_name: flux
    restart: unless-stopped
    ports:
      - "5000:5000"
    environment:
      TZ: UTC
      # Keep the encryption key inside the persistent data volume (see below)
      FLUX_MASTER_KEY_FILE: /app/server/data/config-master.key
      # SERVER_BASE_URL: https://flux.example.com
      # TRUST_PROXY: "1"
    volumes:
      - ./flux-data:/app/server/data      # database, settings, encryption key, caches
      - ./flux-temp:/app/temp             # HLS transcode scratch space
      - /path/to/your/media:/media:ro     # <- replace with your media folder(s)
```

**2. Start it:**

```bash
docker compose up -d
```

**3. Open** `http://<your-server>:5000` and add libraries using the container path, for example `/media/Movies`.

### Keep your data and encryption key

FLUX encrypts stored credentials (API keys, SMTP and OAuth secrets) with a master key. When `FLUX_MASTER_KEY` and `FLUX_MASTER_KEY_FILE` are not set, FLUX creates the key at `server/secrets/config-master.key`. In the container that path is **not** inside a mounted volume, so recreating the container would lose the key and the saved secrets could no longer be decrypted.

Set `FLUX_MASTER_KEY_FILE` to a path under the data volume, as in the example above (`/app/server/data/config-master.key`). Then:

- Back up `flux-data/` as a whole. The database and the key must be backed up **together**.
- Treat the key file like a password. Do not commit it or share it.
- If the key is lost, saved secrets must be entered again in **Dashboard → Settings**.

## First run

While installation is incomplete FLUX serves a public setup wizard at `/setup`. It creates the first admin account and basic settings. Once setup is complete the wizard API closes (it returns `410 Gone`), and everything else is configured from **Dashboard → Settings**.

Then add your media folders from **Dashboard → Libraries**.

## Configuration

Settings can come from environment variables in `server/.env` or from the dashboard. Values saved in the dashboard are stored encrypted. Startup-critical values such as `PORT` are environment-first.

| Variable | Purpose |
|---|---|
| `PORT` | HTTP port (default `5000`) |
| `SERVER_BASE_URL` | Public URL, used in emails, OAuth and share links |
| `ALLOWED_ORIGINS` | Extra CORS origins (LAN, Docker and the server's own addresses are allowed automatically) |
| `TRUST_PROXY` | Reverse proxy trust: hop count, `loopback`, CIDR list or `false` |
| `FLUX_MASTER_KEY` / `FLUX_MASTER_KEY_FILE` | Encryption key for stored credentials, or the location of its key file |
| `TMDB_API_KEY` / `TMDB_READ_ACCESS_TOKEN` | Metadata, posters, cast and trailers |
| `OMDB_API_KEY` | Extra ratings |
| `SUBSOURCE_API` | Automatic subtitle downloads |
| `YOUTUBE_API_KEY` | Trailer view-count sorting |
| `EMAIL_PROVIDER`, `SMTP_*`, `RESEND_*` | Verification and recovery emails |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` | Google sign-in |
| `FIREBASE_SERVICE_ACCOUNT_JSON` / `_PATH` | Web push notifications |
| `HLS_TEMP_DIR`, `MAX_TEMP_MB`, `HLS_SEGMENT_DURATION` | Transcode scratch space and segmenting |
| `MAX_SESSIONS`, `SESSION_TIMEOUT_MS` | Concurrent stream limits |
| `HWACCEL`, `TRANSCODE_PREFERENCE`, `ENABLE_MULTI_QUALITY`, `PREFER_DIRECT_PLAY` | Transcoding behaviour |
| `VIDEO_EXTENSIONS` | File types counted as video by the library |
| `STORAGE_ALERT_PERCENT`, `STORAGE_ALERT_MIN_FREE_GB` | Low-storage alerts |

The full, validated list is in [`server/config/configRegistry.js`](./server/config/configRegistry.js). Each setting declares whether it is secret, whether it applies live or needs a restart, and who may edit it.

## Commands

| Command | Description |
|---|---|
| `npm run dev` | Development: API and web together with live reload |
| `npm run dev:server` / `npm run dev:web` | Run only the API or only the web app |
| `npm start` | Production: build if needed, serve API and web from one process |
| `npm run build` | Build the web app only |
| `npm run setup` | Install dependencies and prepare the database, then stop |
| `npm run doctor` | Check Node, npm, FFmpeg, folders and ports without changing anything |

Launcher state is kept in `.flux/` and is safe to delete.

## Architecture

```
┌───────────────────────────────┐        ┌────────────────────────────────────────┐
│  Browser / PWA                │        │  FLUX server (single Node.js process)  │
│  React 19 · hls.js · Query    │◄──────►│  Express 5                             │
└───────────────────────────────┘  HTTP  │   ├─ /auth /admin /api/*  (REST)       │
                                         │   ├─ /stream /s/:code     (media)      │
                                         │   └─ static web app (production)       │
                                         │                                        │
                                         │  Services                              │
                                         │   ├─ Playback decision engine          │
                                         │   ├─ FFmpeg transcoder + HW accel      │
                                         │   ├─ Scanner · ffprobe · metadata      │
                                         │   ├─ Subtitles · IPTV · trailers       │
                                         │   └─ Notifications · push · storage    │
                                         │                                        │
                                         │  Storage                               │
                                         │   ├─ SQLite (Prisma + libSQL)          │
                                         │   ├─ server/data (JSON stores, caches) │
                                         │   └─ HLS temp directory                │
                                         └────────────────────────────────────────┘
```

A small supervisor (`server/supervisor.js`) restarts the server if it crashes, and a startup preflight makes sure the database and Prisma client exist before the API starts.

## API overview

All routes are served by the same process. Most need a valid JWT, an approved account and the relevant permission.

| Area | Mount point |
|---|---|
| Authentication | `/auth` |
| Admin | `/admin`, `/api/admin-dashboard` |
| Library, media, metadata | `/api/library`, `/api/media`, `/api/metadata`, `/api/mediainfo` |
| Categories, recommendations | `/api/categories`, `/api/recommendations` |
| History, watch time, user, permissions | `/api/history`, `/api/watchtime`, `/api/user`, `/api/permissions` |
| Reviews and discussions | `/api/reviews` |
| Trailers, live TV | `/api/trailers`, `/api/live` |
| Notifications, sessions | `/api/notifications`, `/api/sessions` |
| Streaming | `/stream`, `/stream/start/:id`, `/stream/share`, `/s/:code` |
| Setup and configuration | `/api/setup`, `/api/config` |
| Health | `/health`, `/api/info` |

For the project folder layout, coding standards and how to contribute, see [CONTRIBUTING.md](./CONTRIBUTING.md).
