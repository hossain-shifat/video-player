<p align="center">
  <img src="assets/banner.jpg" alt="FLUX, a self-hosted media server for movies, series, anime and live TV" width="100%">
</p>

<h1 align="center">FLUX</h1>

<p align="center">
  A self-hosted media server and streaming platform for your own movies, series, anime and live TV.<br>
  One Node.js process, FFmpeg for transcoding, SQLite for data. No cloud, no subscription, no tracking.
</p>

<p align="center">
  <img alt="Self-hosted" src="https://img.shields.io/badge/self--hosted-de1d3f?style=flat-square">
  <img alt="Node.js" src="https://img.shields.io/badge/node-%E2%89%A5%2020.19-de1d3f?style=flat-square&logo=node.js&logoColor=white">
  <img alt="React" src="https://img.shields.io/badge/react-19-de1d3f?style=flat-square&logo=react&logoColor=white">
  <img alt="Express" src="https://img.shields.io/badge/express-5-de1d3f?style=flat-square">
  <img alt="Docker" src="https://img.shields.io/badge/docker-ready-de1d3f?style=flat-square&logo=docker&logoColor=white">
  <img alt="License" src="https://img.shields.io/badge/license-non--commercial-de1d3f?style=flat-square">
  <a href="https://github.com/hossain-shifat/video-player/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/hossain-shifat/video-player?color=de1d3f&style=flat-square"></a>
</p>

<p align="center">
  <a href="#get-started"><b>Get started</b></a> ·
  <a href="#preview">Preview</a> ·
  <a href="#why-flux-is-different">Why FLUX</a> ·
  <a href="#features">Features</a> ·
  <a href="#how-playback-works">Playback</a> ·
  <a href="#contributing">Contributing</a> ·
  <a href="https://github.com/hossain-shifat/video-player/issues">Issues</a>
</p>

---

> [!IMPORTANT]
> **FLUX is open source and free for non-commercial use only.** You may not sell it, host it as a paid service, or bundle it into a commercial product. If anyone does, they do so entirely at their own risk. **The FLUX officials, maintainers and contributors are not responsible for it.** See [Legal](#legal).

## Get started

You need **Node.js 20.19 or newer** and **FFmpeg** on your `PATH`, or just Docker.

**With the launcher** (installs, prepares the database, builds and starts everything):

```bash
git clone https://github.com/hossain-shifat/video-player.git
cd video-player
npm start          # production: one process serves the API and the web app
# npm run dev      # development: live reload for API and web
```

**With Docker or CasaOS:**

```bash
docker compose up -d
```

Open `http://<your-server>:5000`. On a fresh install you land on the **setup wizard**, where you create the admin account. Then add your media folders from **Dashboard → Libraries**.

[![Open the full setup guide](https://img.shields.io/badge/Full%20setup%20guide-de1d3f?style=for-the-badge)](#build-it)

## Preview

<p align="center">
  <img src="assets/showcase.jpg" alt="FLUX on laptop, tablet and phone" width="100%">
</p>

> Screenshots come from the real FLUX web app running on a demo library. The titles, posters and people shown are **original sample content** made for this page, so your own library will show your real posters and metadata.

| Home | Browse | Title details |
|:---:|:---:|:---:|
| <img src="assets/screens/home.jpg" width="290"> | <img src="assets/screens/browse.jpg" width="290"> | <img src="assets/screens/details.jpg" width="290"> |

| Player | Admin overview | Usage analytics |
|:---:|:---:|:---:|
| <img src="assets/screens/player.jpg" width="290"> | <img src="assets/screens/dashboard.jpg" width="290"> | <img src="assets/screens/usage.jpg" width="290"> |

**On a phone**

| Home | Browse | Details |
|:---:|:---:|:---:|
| <img src="assets/screens/phone-home.jpg" width="240"> | <img src="assets/screens/phone-browse.jpg" width="240"> | <img src="assets/screens/phone-details.jpg" width="240"> |

**Player** (landscape on phones, with touch gestures)

<p align="center">
  <img src="assets/screens/phone-player.jpg" alt="Landscape player on a phone" width="75%">
</p>

<details>
<summary>More screens</summary>

| Users | Libraries | Media |
|:---:|:---:|:---:|
| <img src="assets/screens/users.jpg" width="290"> | <img src="assets/screens/libraries.jpg" width="290"> | <img src="assets/screens/media.jpg" width="290"> |

| Tablet home | Tablet details |
|:---:|:---:|
| <img src="assets/screens/tablet-home.jpg" width="290"> | <img src="assets/screens/tablet-details.jpg" width="290"> |

<p align="center">
  <img src="assets/mobile.jpg" alt="FLUX on phones" width="100%">
</p>

</details>

---

## Why FLUX is different

Most media servers want a cloud account, a heavy install, or a monthly fee. FLUX is built so none of that is needed.

- **One process, one database file.** The Express API and the built React app are served by a single Node.js process. SQLite is created and migrated automatically. No separate database server.
- **Direct play first.** FLUX picks the cheapest path that works: Direct Play, Direct Stream, Audio Transcode, and only then a Full Transcode to HLS. Your CPU stays quiet when it can.
- **Hardware acceleration, detected for you.** Intel QSV, VAAPI and NVIDIA NVENC are probed at startup, with a CPU fallback.
- **You decide who gets in.** New accounts can wait for admin approval. Per user you control libraries, adult content, downloads, live TV and maximum quality, with optional access expiry.
- **Configure from the browser.** A setup wizard on first run, then a Settings page. Secrets are stored encrypted and never sent back to the browser.
- **Real admin tooling.** Action queue, live activity, usage analytics, system health, storage alerts, job list, logs, uploads and a user manager, all built in.
- **Safer by default.** Argon2 password hashing, short-lived tokens, separate per-device stream tokens, rate limiting, an origin policy and proxy awareness.
- **A UI with a theme system.** Ten built-in themes, installable as a PWA, with responsive layouts and touch gestures in the player.
- **Easy to run.** One launcher command installs, prepares the database, builds the web app and starts everything. Steps are skipped when nothing changed.

## Features

**Library and metadata**
- Scan one or more media folders and group files into movies, series and anime
- Posters, cast, crew and ratings from **TMDB**, with optional **OMDb** ratings
- ffprobe media info (codecs, containers, audio and subtitle tracks) cached on disk
- Smart categories, a category bar, search, a discover page, person pages, watchlist and favourites
- Trailers from TMDB, with optional YouTube Data API sorting, refreshed on a schedule
- Reviews, reactions and threaded discussions for every title

**Playback**
- Playback decision engine with HLS output and a multi-quality ladder from 4K to 360p
- Segment-based seeking, with transcoding restarted at the requested segment
- Custom player: swipe for brightness, volume and seek, double tap to skip, hold for 2x, speed, screen lock, night mode, sleep timer and screenshots
- Subtitles, including automatic downloads from **SubSource**
- Resume, continue watching and watch history
- Short share links for streams (`/s/:code`)

**Live TV**
- IPTV playlist import (M3U) with resolution, country and category parsing
- Category pages, channel cards and a dedicated live player
- Optional EPG controller and channel state tracking

**Accounts and security**
- Email and password sign-in, optional **Google OAuth**
- Email verification and password recovery by OTP (Resend or SMTP)
- JWT access and refresh tokens, device and session management
- Admin approval, roles, per-user permissions and access expiry
- 30-day recoverable account deletion with an audit trail

**Admin dashboard**
- Overview, Media, Libraries, Subtitles, Uploads, IPTV, Live Streams, Users, Announcements, Jobs, Storage, System Health, Logs and Settings
- Resumable chunked uploads (Uppy)

**Notifications**
- In-app notifications and optional **Firebase Cloud Messaging** web push
- New device sign-in, new media, low storage and announcements
- Storage monitor with configurable thresholds

## Build it

### Requirements

| Tool | Version | Notes |
|---|---|---|
| Node.js | 20.19 or newer | The Docker image uses Node 24 |
| FFmpeg and ffprobe | Recent stable | On your `PATH` (already in the Docker image) |
| GPU or Intel iGPU | Optional | For hardware transcoding |

Optional API keys unlock more features: TMDB (strongly recommended), OMDb, SubSource, YouTube, Google OAuth, Firebase, and Resend or SMTP. Check your machine at any time with a read-only report:

```bash
node flux.js doctor
```

### Run it

```bash
git clone https://github.com/hossain-shifat/video-player.git
cd video-player

npm run dev        # development with live reload (API and web)
npm start          # production, builds the web app if needed
```

While `npm run dev` is running, type `rs` + Enter to restart the server, `rw` + Enter to restart the web app, or `r` + Enter for both.

### Docker

Edit `docker-compose.yml` and point the media volume at your library:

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
      # SERVER_BASE_URL: https://flux.example.com
      # TRUST_PROXY: "1"
    volumes:
      - ./flux-data:/app/server/data      # database, keys, settings, caches (back this up)
      - ./flux-temp:/app/temp             # HLS transcode scratch space
      - /path/to/your/media:/media:ro     # your media folder(s)
```

```bash
docker compose up -d
```

Inside FLUX, add libraries using the container path, for example `/media/Movies`.

### First run

While installation is incomplete FLUX serves a public setup wizard at `/setup`. It creates the first admin account and basic settings. Once setup is complete the wizard API closes (it returns `410 Gone`), and everything else is configured from **Dashboard → Settings**.

### Configuration

Settings can come from environment variables in `server/.env` or from the dashboard. Values saved in the dashboard are stored encrypted. Startup-critical values such as `PORT` are environment-first.

| Variable | Purpose |
|---|---|
| `PORT` | HTTP port (default `5000`) |
| `SERVER_BASE_URL` | Public URL, used in emails, OAuth and share links |
| `ALLOWED_ORIGINS` | Extra CORS origins (LAN, Docker and the server's own addresses are allowed automatically) |
| `TRUST_PROXY` | Reverse proxy trust: hop count, `loopback`, CIDR list or `false` |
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

## How playback works

For every stream request FLUX inspects the file (container, video codec, audio codec) and the client, then picks the cheapest path that works.

| Mode | What happens | Typical file |
|---|---|---|
| **Direct Play** | The original file is served with HTTP range requests | H.264 and AAC in MP4 |
| **Direct Stream** | The container is remuxed into HLS without re-encoding | H.264 in MKV |
| **Audio Transcode** | Video is copied, audio is re-encoded | AC3, E-AC3, DTS or TrueHD audio |
| **Full Transcode** | FFmpeg re-encodes to HLS, with hardware acceleration when available | HEVC, VC-1, MPEG-2, Xvid |

| Quality | Resolution | Video bitrate |
|---|---|---|
| 4K | 3840x2160 | 20 Mbps |
| 1080p | 1920x1080 | 8 Mbps |
| 720p | 1280x720 | 4 Mbps |
| 480p | 854x480 | 1.5 Mbps |
| 360p | 640x360 | 0.8 Mbps |

Seeking is segment based. If the player asks for a segment far ahead of the running transcode, FLUX restarts the job there, and a background sweeper removes segments behind the playhead.

## Users and permissions

- **Roles:** `user` and `admin`
- **Account status:** `pending`, `approved`, `blocked`, `rejected`
- **Per-user permissions:** allowed libraries, adult content, downloads, live TV and maximum quality (default `1080p`)
- **Optional expiry:** grant access until a given date

Admins manage all of this from **Dashboard → Users**.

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

| Layer | Technology |
|---|---|
| Web app | React 19, React Router 7, Vite 8, Tailwind CSS 4, DaisyUI 5, TanStack Query 5 |
| Player | hls.js, Video.js (React), `@use-gesture/react` |
| API server | Node.js, Express 5 |
| Database | SQLite through Prisma 7 and libSQL |
| Auth | Argon2, JSON Web Tokens, Google OAuth |
| Media | FFmpeg and ffprobe through `fluent-ffmpeg` |
| Email and push | Resend or Nodemailer, Firebase Admin (FCM) |
| Uploads | Uppy |

## Project layout

```
flux.js                 launcher: dev, start, build, setup, doctor
Dockerfile              multi-stage image (web build + runtime with FFmpeg)
docker-compose.yml
assets/                 README banner, screenshots and the screenshot framing tool
server/
  server.js             entry point
  supervisor.js         restarts the server on crash
  auth/                 middleware, routes, services (JWT, OAuth, OTP, permissions)
  config/               config registry, manager, provisioning, install state
  controllers/ routes/  live, media, streaming, trailers, user, admin, system
  services/             notifications, push, subtitles
  metadata/             TMDB client, filename parser, metadata store
  utils/                scanner, ffprobe, transcoder, hwAccel, IPTV, stores
  prisma/               schema and migrations
web/
  src/api/              API client modules
  src/auth/             auth context and route gates
  src/Components/       reusable UI (media cards, live, layout, category)
  src/dashboard/        admin dashboard pages and hooks
  src/pages/            home, player, live, settings, discover, reviews, ...
  src/Setup/            first-run setup wizard
```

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

## Status

- The screenshots above were taken from the running app: setup, library scan, browse, details, direct-play player and the admin dashboard.
- Hardware acceleration and the Docker image were **not** exercised while preparing this documentation. Please report anything odd on your hardware.
- There is no automated CI yet and test coverage is small. Run `npm run lint --prefix web` and `npm run build` before sending changes.
- The image files in `assets/screens` use demo data and sample artwork.

## Contributing

Contributions are welcome: bug reports, fixes, features, docs, design and testing.

- All pull requests go to the **`dev`** branch. `main` holds stable releases and is updated by maintainers only.
- Create your branch from `dev`, for example `feat/subtitle-offset-control` or `fix/hls-seek-loop`.
- Use [Conventional Commits](https://www.conventionalcommits.org/) for commit messages.

Read **[CONTRIBUTING.md](./CONTRIBUTING.md)** for setup, project structure, coding standards, how-to guides, testing, the pull request template and the release process.

## Legal

- **FLUX is open source and free for non-commercial use only.** Commercial use needs separate written permission from the copyright holders.
- **Use only media you are allowed to use.** FLUX does not provide, host or distribute any media. You are responsible for the content on your own server and for following the laws that apply to you.
- **Misuse is not our responsibility.** If anyone uses, sells, hosts, redistributes or modifies FLUX in a way that breaks its license, including any commercial use, they do so entirely at their own risk. The FLUX officials, maintainers and contributors are not responsible or liable for it.
- FLUX is provided **"as is"**, without warranty of any kind.

| You may | You may not |
|---|---|
| Use it for personal, home, educational and other non-commercial purposes | Sell it, rent it or sublicense it |
| Self-host it on your own hardware or private network | Offer it, or access to it, as a paid or ad-supported service |
| Study, modify and improve the code | Bundle it into a commercial product or use it in a for-profit business |
| Share it for non-commercial purposes under the same license | Remove copyright, license or attribution notices |

Third-party components keep their own licenses. The in-app **Licenses** page (`/licenses`) lists them.

| Component | License |
|---|---|
| React, Express, Vite, Tailwind CSS, DaisyUI | MIT |
| Prisma, hls.js | Apache-2.0 |
| SQLite | Public domain |
| FFmpeg (installed separately or in the Docker image) | LGPL or GPL, depending on the build |
| TMDB API | TMDB terms. FLUX uses the TMDB API but is not endorsed or certified by TMDB |

## License

Copyright (c) 2026 FLUX Contributors

FLUX is released under the **FLUX Non-Commercial License**. See the [LICENSE](./LICENSE) file for the full terms.
