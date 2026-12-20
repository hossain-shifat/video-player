<p align="center">
  <img src="assets/banner.jpg" alt="FLUX, a self-hosted media server for movies, series, anime and live TV" width="100%">
</p>

<h1 align="center">FLUX</h1>

<p align="center">
  A self-hosted media server and streaming app for your own movies, series, anime and live TV.<br>
  Built for home servers, NAS boxes and self-hosting platforms. No cloud, no subscription, no tracking.
</p>

<p align="center">
  <img alt="SELF-HOSTED" src="https://img.shields.io/badge/SELF--HOSTED-de1d3f?style=for-the-badge&labelColor=1d2029">
  <img alt="NODE.JS 20.19+" src="https://img.shields.io/badge/NODE.JS-20.19%2B-de1d3f?style=for-the-badge&logo=node.js&logoColor=white&labelColor=1d2029">
  <img alt="REACT 19" src="https://img.shields.io/badge/REACT-19-de1d3f?style=for-the-badge&logo=react&logoColor=white&labelColor=1d2029">
  <img alt="EXPRESS 5" src="https://img.shields.io/badge/EXPRESS-5-de1d3f?style=for-the-badge&labelColor=1d2029">
  <img alt="DOCKER READY" src="https://img.shields.io/badge/DOCKER-READY-de1d3f?style=for-the-badge&logo=docker&logoColor=white&labelColor=1d2029">
  <img alt="NON-COMMERCIAL" src="https://img.shields.io/badge/LICENSE-NON--COMMERCIAL-de1d3f?style=for-the-badge&labelColor=1d2029">
  <a href="https://github.com/hossain-shifat/video-player/stargazers"><img alt="STARS" src="https://img.shields.io/github/stars/hossain-shifat/video-player?style=for-the-badge&color=de1d3f&labelColor=1d2029"></a>
</p>

<p align="center">
  <a href="#get-started"><b>Get started</b></a> ·
  <a href="#preview">Preview</a> ·
  <a href="#why-flux-is-different">Why FLUX</a> ·
  <a href="#features">Features</a> ·
  <a href="#how-playback-works">Playback</a> ·
  <a href="#admin-dashboard">Admin</a> ·
  <a href="#contributing">Contributing</a> ·
  <a href="https://github.com/hossain-shifat/video-player/issues">Issues</a>
</p>

---

## Get started

You need **Node.js 20.19 or newer** and **FFmpeg** on your `PATH`, or just Docker.

**With the launcher** (installs, prepares the database, builds and starts everything):

```bash
git clone https://github.com/hossain-shifat/video-player.git
cd video-player
npm start          # production: one process serves the API and the web app
# npm run dev      # development: live reload for API and web
```

**With Docker.** First open `docker-compose.yml` and replace `/path/to/your/media` with the folder that holds your library (the [setup guide](./SETUP.md#run-with-docker) shows exactly how), then run:

```bash
docker compose up -d
```

Open `http://<your-server>:5000`. On a fresh install you land on the **setup wizard**, where you create the admin account. Then add your media folders from **Dashboard → Libraries**.

[![Open the full setup guide](https://img.shields.io/badge/FULL%20SETUP%20GUIDE-de1d3f?style=for-the-badge)](./SETUP.md)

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

- **One process, one database file.** The API and the web app are served by a single Node.js process, and the SQLite database is created for you. No separate database server.
- **Direct play first.** FLUX picks the cheapest path that works: Direct Play, Direct Stream, Audio Transcode, and only then a Full Transcode to HLS. Your CPU stays quiet when it can.
- **Hardware acceleration, detected for you.** Intel QSV, VAAPI and NVIDIA NVENC are probed at startup, with a CPU fallback.
- **You decide who gets in.** New accounts can wait for admin approval. Per user you control libraries, adult content, downloads, live TV and maximum quality, with optional access expiry.
- **Configure from the browser.** A setup wizard on first run, then a Settings page. Secrets are stored encrypted and never sent back to the browser.
- **Real admin tooling.** Action queue, live activity, usage analytics, system health, storage alerts, jobs, logs, uploads and a user manager are all built in.
- **A UI with a theme system.** Ten built-in themes, an installable PWA, responsive layouts, and touch gestures in the player.

## Features

### Browse and discover
- A home page with a hero carousel, **Continue Watching**, a genre and category bar, and rows for movies, series and anime
- Smart categories, search, a Discover page, person pages, **watchlist** and **favourites**
- Recommendations based on what you watch, plus trailers and popular reviews
- Layouts that adapt from phones to large desktops

### Title pages
- Poster, tagline, release date, runtime and language, with **TMDB** and **IMDb** ratings (OMDb optional)
- Quality and audio chips such as resolution, multi audio and language
- Genres, synopsis, **cast and crew** with photos, and rating breakdowns
- **Reviews, reactions and threaded discussions** for every title
- One-tap **Play**, **Resume**, **Watchlist**, **Favourite** and **Trailer**

### Library and metadata
- Scans one or more media folders and groups files into movies, series and anime
- Understands common release file names: title, year, season and episode, resolution, source and languages
- ffprobe media info (codecs, containers, audio and subtitle tracks) cached on disk
- Metadata, posters, cast, crew and trailers from **TMDB**
- Per-library health, scan status, disk capacity and runtime totals

### Player
- Plays directly in the browser whenever the file allows it, otherwise HLS with segment-based seeking
- Quality selection from 4K down to 360p, with an automatic mode
- **Touch gestures:** swipe for brightness, volume and seek, double tap to skip 10 seconds, hold for 2x
- Speed control, screen lock, aspect ratio, repeat, night mode, sleep timer and screenshots
- Audio and subtitle track pickers, picture-in-picture and fullscreen
- Landscape-first on phones, keyboard shortcuts on desktop
- Resume where you left off, continue watching, and full watch history
- Short **share links** for streams

### Subtitles
- Embedded and external subtitle tracks
- Automatic subtitle downloads from **SubSource**, with a queue managed in the dashboard

### Live TV
- Import **IPTV** playlists (M3U), with resolution, country and category parsing
- Category pages, channel cards and a dedicated live player
- Optional programme guide (EPG) support and channel state tracking

### Accounts and access
- Email and password sign-in, optional **Google** sign-in
- Email verification and password recovery by one-time code
- Device and session management, with new-device sign-in alerts
- Admin approval, roles and **per-user permissions**: libraries, adult content, downloads, live TV and maximum quality
- Optional access expiry, and 30-day recoverable account deletion with an audit trail

### Notifications
- In-app notifications and optional **web push** through Firebase Cloud Messaging
- New device sign-ins, new media, low storage and announcements, each with its own toggle
- Storage monitor with configurable alert thresholds

### Look and feel
- **Ten built-in themes**, with font, density and card style options
- Installable **PWA** with push support
- Resumable chunked **uploads** from the dashboard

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

## Admin dashboard

A full control room for your server, available to admin accounts.

| Page | What you can do |
|---|---|
| **Overview** | Health score, action queue, who is watching right now, watch-time trends, traffic clock, busiest weekdays, resolution mix and engagement insights |
| **Media** | Browse the whole library with type, quality, codec and size, toggle access per title, export to CSV |
| **Libraries** | Add, remove and rescan folders, see disk capacity, runtime totals and per-library health |
| **Subtitles** | Watch the subtitle queue and manage providers |
| **Uploads** | Upload files with resumable chunked transfers |
| **IPTV and Live Streams** | Import playlists and manage live channels |
| **Users** | Approve or reject sign-ups, set roles and permissions, set access expiry, invite users |
| **Announcements** | Send a notification to your users |
| **Jobs, Storage and Logs** | Follow background tasks, disk usage and the server log |
| **System Health** | CPU, memory, GPU, drives and transcoding capability |
| **Settings** | General, Server, Streaming, Storage, Email, Metadata, Authentication, Notifications, Security and Advanced options |

## Users and permissions

- **Roles:** `user` and `admin`
- **Account status:** `pending`, `approved`, `blocked`, `rejected`
- **Per-user permissions:** allowed libraries, adult content, downloads, live TV and maximum quality (default `1080p`)
- **Optional expiry:** grant access until a given date

## Under the hood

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

Configuration, environment variables, architecture and the API overview are in the **[setup guide](./SETUP.md)**.

## Status

- The screenshots above were taken from the running app: setup, library scan, browse, details, direct-play player and the admin dashboard.
- Hardware acceleration and the Docker image were **not** exercised while preparing this documentation. Please report anything odd on your hardware.
- There is no automated CI yet and test coverage is small. Run `npm run lint --prefix web` and `npm run build` before sending changes.
- The images in `assets/` use demo data and sample artwork.

## Contributing

Contributions are welcome: bug reports, fixes, features, docs, design and testing.

- All pull requests go to the **`dev`** branch. `main` holds stable releases and is updated by maintainers only.
- Create your branch from `dev`, for example `feat/subtitle-offset-control` or `fix/hls-seek-loop`.
- Use [Conventional Commits](https://www.conventionalcommits.org/) for commit messages.

Read **[CONTRIBUTING.md](./CONTRIBUTING.md)** for setup, project structure, coding standards, how-to guides, testing, the pull request template and the release process.

## Legal

- **FLUX is open source and free for non-commercial use only.** Commercial use needs separate written permission from the copyright holders.
- **Use only media you are allowed to use.** FLUX does not provide, host or distribute any media. You are responsible for the content on your own server and for following the laws that apply to you.
- FLUX is provided **"as is"**, without warranty of any kind.

| You may | You may not |
|---|---|
| Use it for personal, home, educational and other non-commercial purposes | Sell it, rent it or sublicense it |
| Self-host it on your own hardware or private network | Offer it, or access to it, as a paid or ad-supported service |
| Study, modify and improve the code | Bundle it into a commercial product or use it in a for-profit business |
| Share it for non-commercial purposes under the same license | Remove copyright, license or attribution notices |

**Third-party components** keep their own licenses. The [LICENSE](./LICENSE) file lists them in Part 2, including FFmpeg, the libraries FLUX depends on, fonts, icons and the online services it can use, and reproduces the license texts.

FLUX uses the TMDB API but is not endorsed or certified by TMDB.

## License

Copyright (c) 2026 FLUX Contributors

FLUX is released under the **FLUX Non-Commercial License** (Part 1 of the [LICENSE](./LICENSE) file). Third-party components are covered by their own licenses (Part 2 and the appendices).

---

> [!IMPORTANT]
> **FLUX is open source and free for non-commercial use only.** You may not sell it, host it as a paid service, or bundle it into a commercial product. If anyone does, they do so entirely at their own risk. **The FLUX officials, maintainers and contributors are not responsible for it.** See [Legal](https://github.com/hossain-shifat/video-player?tab=readme-ov-file#legal).

<p align="center">
  <b>Using FLUX? Please give it a star. It helps more people find the project.</b><br><br>
  <a href="https://github.com/hossain-shifat/video-player/stargazers"><img alt="STAR FLUX ON GITHUB" src="https://img.shields.io/badge/%E2%98%85%20STAR%20FLUX%20ON%20GITHUB-de1d3f?style=for-the-badge&labelColor=1d2029"></a>
</p>
