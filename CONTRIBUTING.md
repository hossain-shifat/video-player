# Contributing to FLUX

Thank you for wanting to improve FLUX. This guide explains everything you need to know to report a bug, suggest a feature, set up a development environment, write code that fits the project, and get your pull request merged.

Please read it fully before opening your first pull request. It saves everyone time.

> [!IMPORTANT]
> FLUX is open source and **free for non-commercial use only**. By contributing you agree that your work is provided under the [FLUX Non-Commercial License](./LICENSE). Contributions must never be used to build a paid product or service. See [Legal and licensing](#17-legal-and-licensing).

---

## Table of Contents

1. [Ways to contribute](#1-ways-to-contribute)
2. [Code of conduct](#2-code-of-conduct)
3. [Branch model: `main` and `dev`](#3-branch-model-main-and-dev)
4. [Before you start](#4-before-you-start)
5. [Development environment](#5-development-environment)
6. [Project structure](#6-project-structure)
7. [Step-by-step contribution workflow](#7-step-by-step-contribution-workflow)
8. [Coding standards](#8-coding-standards)
9. [Common tasks: how-to guides](#9-common-tasks-how-to-guides)
10. [Testing](#10-testing)
11. [Commit messages](#11-commit-messages)
12. [Pull requests](#12-pull-requests)
13. [Code review](#13-code-review)
14. [Reporting bugs](#14-reporting-bugs)
15. [Requesting features](#15-requesting-features)
16. [Security issues](#16-security-issues)
17. [Legal and licensing](#17-legal-and-licensing)
18. [Release process (maintainers)](#18-release-process-maintainers)
19. [Getting help](#19-getting-help)
20. [Contributor checklist](#20-contributor-checklist)

---

## 1. Ways to contribute

You do not have to write code to help.

| Type | Examples |
| --- | --- |
| **Report bugs** | Playback fails, wrong metadata, a crash, a layout broken on your phone |
| **Suggest features** | A new setting, a better admin tool, a new player option |
| **Fix bugs** | Pick an open issue and send a fix |
| **Build features** | New pages, API endpoints, dashboard tools, transcoding improvements |
| **Improve docs** | README, setup guides, API notes, code comments, typo fixes |
| **Design** | UI polish, new themes, icons, mockups, accessibility improvements |
| **Test** | Try unusual media files, hardware acceleration on different GPUs, other browsers and devices |
| **Triage** | Reproduce reported bugs, add missing details, label duplicates |
| **Translate** | Help prepare the UI for other languages (open an issue first to agree on an approach) |

Small, focused contributions are always welcome. A one-line typo fix is a real contribution.

---

## 2. Code of conduct

Be respectful and constructive.

- Be kind. Assume good intent. Critique code and ideas, never people.
- No harassment, discrimination, personal attacks, trolling or spam.
- Be patient with newcomers. Everyone started somewhere.
- Keep discussion on topic and in public, so others can learn from it.
- Maintainers may edit, hide or remove comments, close issues and pull requests, and block users who break these rules.

---

## 3. Branch model: `main` and `dev`

FLUX uses two long-lived branches.

| Branch | Purpose | Who pushes | Rules |
| --- | --- | --- | --- |
| `main` | Stable, released code. This is what users run. | Maintainers only | Updated by merging `dev` through a pull request when a release is ready. Never commit to it directly. |
| `dev` | Integration branch. All new work lands here first. | Via pull requests | **Every contributor pull request must target `dev`.** |

```
feature/your-change ──► dev ──► main
   (your fork)       (review)  (release)
```

### Short-lived branches

Create your branch **from `dev`**, never from `main`.

Use a prefix that describes the work, then a short kebab-case summary:

| Prefix | Use for | Example |
| --- | --- | --- |
| `feat/` | New feature | `feat/subtitle-offset-control` |
| `fix/` | Bug fix | `fix/hls-seek-restart-loop` |
| `docs/` | Documentation only | `docs/docker-reverse-proxy` |
| `refactor/` | Code change with no behaviour change | `refactor/stream-session-store` |
| `perf/` | Performance improvement | `perf/library-scan-batching` |
| `test/` | Adding or fixing tests | `test/playback-decision-engine` |
| `chore/` | Tooling, dependencies, config | `chore/bump-vite` |
| `ui/` | Visual or UX only changes | `ui/mobile-player-controls` |

### Rules of thumb

- One branch, one purpose. Do not mix unrelated changes.
- Keep your branch up to date with `dev` (see [step 7](#7-step-by-step-contribution-workflow)).
- Never force-push to `dev` or `main`. Force-pushing your own feature branch is fine.
- Pull requests opened against `main` by contributors will be asked to retarget to `dev`.

---

## 4. Before you start

1. **Search first.** Look through open and closed [issues](https://github.com/hossain-shifat/video-player/issues) and pull requests. Someone may already be working on it.
2. **Open an issue for anything non-trivial.** For a new feature, a large refactor, a database change or anything that touches authentication, permissions or streaming, describe your plan in an issue and wait for feedback. This prevents wasted work.
3. **Claim the issue.** Comment that you want to work on it so two people do not do the same thing.
4. **Keep scope small.** Smaller pull requests are reviewed faster and merged sooner. If your idea is large, split it into steps.

Trivial fixes (typos, obvious one-line bugs, doc corrections) can go straight to a pull request without an issue.

---

## 5. Development environment

### 5.1 Requirements

| Tool | Version | Notes |
| --- | --- | --- |
| Node.js | **20.19 or newer** | The Docker image uses Node 24 |
| npm | Comes with Node | |
| Git | Any recent version | |
| FFmpeg and ffprobe | Recent stable | Must be on your `PATH`. Required for metadata probing, HLS and transcoding |
| Docker | Optional | Only needed to test the container build |
| GPU or Intel iGPU | Optional | Only needed to test hardware acceleration (QSV, VAAPI, NVENC) |

Optional API keys that unlock more features during development:

- **TMDB** (strongly recommended) for posters, cast, metadata and trailers
- OMDb, SubSource, YouTube, Google OAuth, Firebase and Resend or SMTP, only if you work on those features

### 5.2 Fork and clone

1. Fork the repository on GitHub.
2. Clone your fork and add the original as `upstream`:

```bash
git clone https://github.com/<your-username>/video-player.git
cd video-player
git remote add upstream https://github.com/hossain-shifat/video-player.git
git fetch upstream
git checkout -b dev upstream/dev    # local dev branch tracking upstream dev
```

### 5.3 Check your machine

```bash
node flux.js doctor
```

This is read-only. It checks Node, npm, FFmpeg, folders and ports, and tells you what is missing.

### 5.4 Run the app

```bash
npm run dev
```

The launcher installs dependencies for both `server/` and `web/`, prepares the SQLite database, and starts the API and the Vite dev server with live reload. Open the URL it prints.

While the dev command is running you can type:

| Input | Action |
| --- | --- |
| `rs` + Enter | Restart the server only |
| `rw` + Enter | Restart the web app only |
| `r` + Enter | Restart both |

Other useful commands:

| Command | What it does |
| --- | --- |
| `npm run dev:server` | API only, with nodemon |
| `npm run dev:web` | Vite web app only |
| `npm run build` | Build the web app |
| `npm start` | Production mode: one process serves API and built web app |
| `npm run setup` | Install dependencies and prepare the database, then stop |
| `npm run doctor` | Health check without changing anything |

### 5.5 First run

On a fresh install FLUX shows the **setup wizard** at `/setup`. Create the first admin account and basic settings. After that, everything is configured from **Dashboard → Settings**.

Settings can also come from environment variables in `server/.env`. Never commit that file.

### 5.6 Test media

Create a small folder of legal test files you own or that are freely licensed (for example Blender open movies). Add it as a library from the dashboard. For playback work, try a spread of formats so every path of the playback pipeline is exercised:

| Case | Example file |
| --- | --- |
| Direct play | H.264 + AAC in MP4 |
| Direct stream (remux) | H.264 + AAC in MKV |
| Audio transcode | H.264 video with AC3, E-AC3 or DTS audio |
| Full transcode | HEVC, VC-1, MPEG-2 or Xvid video |
| Subtitles | Files with embedded and external subtitle tracks |

> **Never commit media files, posters or any copyrighted content to the repository.**

### 5.7 Resetting your local instance

All local state (database, keys, settings, caches) lives in `server/data/`, which is git-ignored. To start over:

1. Stop the server.
2. Delete `server/data/` (this removes your local users, settings and database).
3. Run `npm run dev` again and go through the setup wizard.

Transcode scratch files live in the HLS temp directory (see `HLS_TEMP_DIR`), also git-ignored.

### 5.8 Docker (optional)

See [SETUP.md](./SETUP.md) for the full Docker guide, including persistent storage and the encryption key.

To check the container build:

```bash
docker compose build
docker compose up
```

Edit the media volume in `docker-compose.yml` first. The app listens on port `5000`.

---

## 6. Project structure

```
.
├── flux.js                 Cross-platform launcher (dev, start, build, setup, doctor)
├── flux.sh / flux.cmd      Wrappers for Linux/macOS and Windows
├── Dockerfile              Multi-stage image (web build + runtime with FFmpeg)
├── docker-compose.yml
├── assets/                 README banner, screenshots and the framing script
├── server/                 Express 5 API (CommonJS)
│   ├── server.js           Entry point
│   ├── supervisor.js       Restarts the server if it crashes
│   ├── auth/               Middleware, routes and services (JWT, OAuth, OTP, permissions)
│   ├── config/             Config registry, manager, provisioning, install state
│   ├── controllers/        live, media, streaming, trailers, user
│   ├── routes/             admin, live, media, streaming, system, trailers, user
│   ├── services/           notifications, push, subtitles
│   ├── metadata/           TMDB client, filename parser, metadata store
│   ├── utils/              scanner, ffprobe, transcoder, hwAccel, IPTV, subtitles, stores
│   ├── prisma/             schema.prisma and migrations
│   ├── scripts/            preflight, client generation, config admin tools
│   └── tests/              Server tests (node:test), files named *.test.js
└── web/                    React 19 + Vite app (ES modules)
    ├── public/             Static files, manifest, push service worker, fonts
    └── src/
        ├── api/            API client modules
        ├── auth/           Auth context, route gates, profile switching
        ├── Components/     Reusable UI (media cards, live, layout, category, auth)
        ├── Context/        React contexts (theme and others)
        ├── dashboard/      Admin dashboard pages, hooks, upload manager
        ├── Hooks/          Auth, Player, Query and Ui hooks
        ├── pages/          Home, Player, Live, Settings, Discover, Reviews, and so on
        ├── Setup/          First-run setup wizard
        ├── routes/         Router configuration
        └── utils/          Shared helpers
```

Rule of thumb: **routes** declare endpoints, **controllers** handle the request and response, **services and utils** hold the logic. Keep that separation.

---

## 7. Step-by-step contribution workflow

### Step 1. Sync your fork

```bash
git fetch upstream
git checkout dev
git merge --ff-only upstream/dev
```

### Step 2. Create a branch from `dev`

```bash
git checkout -b feat/subtitle-offset-control
```

### Step 3. Make your changes

- Keep commits small and logical.
- Follow the [coding standards](#8-coding-standards).
- Add or update tests and docs where relevant.

### Step 4. Check your work locally

```bash
# Frontend lint
npm run lint --prefix web

# Frontend production build
npm run build

# Server tests
npm test --prefix server

# Health check
npm run doctor
```

Then run the app (`npm run dev`) and test the feature by hand. See [Testing](#10-testing) for what to check per area.

### Step 5. Keep your branch current

If `dev` moved while you worked, rebase on it:

```bash
git fetch upstream
git rebase upstream/dev
```

Resolve conflicts, run the checks again, then push:

```bash
git push --force-with-lease origin feat/subtitle-offset-control
```

(`--force-with-lease` is safe on your own feature branch after a rebase.)

### Step 6. Open a pull request

On GitHub, open a pull request from your branch **into `hossain-shifat/video-player` branch `dev`**. Fill in the template from [section 12](#12-pull-requests).

### Step 7. Respond to review

Push follow-up commits to the same branch. The pull request updates automatically. When a reviewer's comment is addressed, reply or resolve the thread. Do not open a new pull request for review changes.

### Step 8. After merge

```bash
git checkout dev
git fetch upstream
git merge --ff-only upstream/dev
git branch -d feat/subtitle-offset-control
git push origin --delete feat/subtitle-offset-control
```

---

## 8. Coding standards

### 8.1 General

- Write clear, readable code. Prefer simple over clever.
- Match the style of the file you are editing.
- Use **4 spaces** for indentation, **double quotes** for strings and **semicolons**.
- Use descriptive names. Avoid single-letter variables outside tiny loops.
- Comments explain **why**, not what. Keep them accurate.
- Remove dead code, debug logging and commented-out blocks before submitting.
- Do not reformat or rename unrelated code. It makes the diff hard to review.
- Never commit secrets: API keys, tokens, passwords, `.env` files, or the contents of `server/data/`.

### 8.2 Server (`server/`)

- **CommonJS** modules (`require` and `module.exports`). Files start with `"use strict";` and a short header comment describing the file's purpose.
- Use `async` and `await`. Always handle rejected promises and send a meaningful HTTP status.
- Validate and sanitise every input from the client (params, query, body, headers).
- Protect routes with the existing auth middleware, then check **permissions** (approved status, role, library access, adult-content gate, download, live TV, max quality) where relevant. Do not skip checks "because the UI hides it".
- Read configuration through the config registry and manager. Do not read `process.env` all over the code.
- Never log secrets, tokens, password hashes, OTP codes or full stream URLs containing tokens.
- Do not block the event loop. Use streams for large files and child processes for FFmpeg.
- Clean up child processes, temp files and sessions on exit, error and client disconnect.
- Keep controllers thin. Put reusable logic in `services/` or `utils/`.

### 8.3 Web app (`web/`)

- **ES modules** and **React function components** with hooks. No class components.
- Server data goes through **TanStack Query**. Put query and mutation hooks in `src/Hooks/Query`, and raw API calls in `src/api`. Components should not call `fetch` directly.
- Style with **Tailwind CSS 4** and **DaisyUI 5** classes and theme tokens (`bg-base-100`, `text-primary` and so on). **Do not hard-code colours.** FLUX ships 10 themes and the logo, favicon and UI all recolour from theme tokens. A hard-coded colour will look wrong in other themes.
- Build **responsive** layouts. Check desktop, tablet and phone widths.
- Make UI **accessible**: semantic elements, labels for icon-only buttons, visible keyboard focus, sufficient contrast, and respect `prefers-reduced-motion`.
- Keep components small and reusable. Place shared UI in `src/Components`, page-specific code next to the page in `src/pages`.
- Handle loading, empty and error states. A blank screen is a bug.
- Avoid unnecessary re-renders and heavy work in render. Memoise only when it helps.
- Run `npm run lint --prefix web` and fix every warning you introduced.

### 8.4 Database (Prisma and SQLite)

- The schema is in `server/prisma/schema.prisma`. Migrations are in `server/prisma/migrations`.
- Prefer **additive** changes (new tables or nullable or defaulted columns). Avoid destructive changes. If one is unavoidable, explain the upgrade path in the pull request.
- Create a real migration with Prisma (see [Database changes](#93-database-changes)) and commit the generated migration folder.

### 8.5 Performance and resource use

FLUX runs on home servers, NAS boxes and small VPS machines. Respect that:

- Avoid loading entire libraries into memory.
- Batch database writes during scans.
- Cache expensive results (ffprobe output, metadata) and invalidate correctly.
- Be careful with transcoding: every extra FFmpeg process costs CPU or GPU.

---

## 9. Common tasks: how-to guides

### 9.1 Add an API endpoint

1. Add the route in the matching file under `server/routes/` (or `server/auth/routes/` for auth).
2. Add or extend a controller in `server/controllers/<area>/`.
3. Put the logic in `server/services/` or `server/utils/<area>/`.
4. Apply auth middleware, then permission checks.
5. Validate input and return consistent JSON errors.
6. Add the client function in `web/src/api/`, then a query or mutation hook in `web/src/Hooks/Query/`.
7. Test it manually with an approved user, a blocked or pending user, an admin and no token.

### 9.2 Add or change a setting

All settings are declared in `server/config/configRegistry.js`. Each entry says:

- its key and type
- whether it is secret
- whether a change applies **live** or needs a **restart**
- who may edit it

Add the entry there, then expose it in the dashboard **Settings** page. Secrets are stored encrypted and must never be returned to the browser in plain text.

### 9.3 Database changes

1. Edit `server/prisma/schema.prisma`.
2. From the `server/` folder create the migration:

```bash
cd server
npx prisma migrate dev --name add_my_table
```

3. Review the generated SQL in `server/prisma/migrations/<timestamp>_add_my_table/`.
4. Run the app and confirm startup works. The preflight step also makes sure missing tables exist and regenerates the Prisma client.
5. Commit the schema **and** the migration folder.

Explain schema changes in your pull request description and mention any data migration or backfill needed.

### 9.4 Add a page to the web app

1. Create the page under `web/src/pages/<PageName>/`.
2. Register the route in `web/src/routes/routes.jsx`. Use the right gate for it (public, signed in, approved, admin).
3. Add a nav link if needed.
4. Create hooks and API functions (see 9.1).
5. Test at desktop, tablet and phone sizes, in at least a dark and a light theme.

### 9.5 Add an admin dashboard page

Dashboard pages live in `web/src/dashboard/`. Add the page, its data hook, the route, and the sidebar entry. Admin-only endpoints must be protected on the **server** with admin checks.

### 9.6 Add or change a theme

Built-in themes are defined in `web/src/Context/themeContext.jsx` (`BUILTIN_THEMES`) with a base, primary and accent preview colour. Check contrast of text on every surface, the player controls, badges and charts.

### 9.7 Change playback or transcoding

This is the most sensitive area. The pipeline decides between **Direct Play, Direct Stream, Audio Transcode and Full Transcode**, builds the FFmpeg command, and serves HLS segments.

Before opening a pull request for changes in `server/utils/streaming/` or the streaming controllers:

- Test every row of the test-media table in [5.6](#56-test-media).
- Test seeking: forward, backward and far jumps (the transcoder restarts at the requested segment).
- Test stopping playback, closing the tab and losing the connection. FFmpeg processes and temp segments must be cleaned up.
- Test quality switching and the `MAX_SESSIONS` limit.
- If you touched hardware acceleration, state which hardware and driver you tested (QSV, VAAPI, NVENC) and confirm the CPU fallback still works.
- Include before and after numbers (CPU use, start time) for performance claims.

### 9.8 Change authentication or permissions

Changes here need extra care and extra review:

- Do not weaken password hashing, token lifetimes, session checks or rate limits.
- Keep access, refresh and stream tokens separate.
- Re-check approval status and permissions on the server for every protected request.
- Describe the threat you considered in the pull request.

### 9.9 Add a notification type or a push event

Notifications are handled in `server/services/` (in-app and Firebase push). Add the type, give it a de-duplication key where repeats are possible, add a toggle if it should be user-controllable, and respect the existing `NOTIFY_*` settings.

### 9.10 Add a dependency

Think twice. Every dependency is long-term maintenance and a supply-chain risk.

- Prefer the standard library or an existing dependency.
- Check the license. **MIT, BSD, ISC and Apache-2.0** are fine. Avoid copyleft licenses (GPL, AGPL) and anything that forbids non-commercial redistribution or conflicts with the FLUX license. If unsure, ask in your issue.
- Check it is maintained and has a reasonable size.
- Add it in the right place (`server/package.json` or `web/package.json`) and commit the updated lockfile.
- Add it to the in-app license lists in `web/src/pages/Licenses/licenseConfig.js` (`FRONTEND_LIBS` or `BACKEND_LIBS`) and to the table in **Part 2** of [LICENSE](./LICENSE).
- Do not add dependencies licensed under AGPL, GPL or a proprietary license without discussing it in an issue first, because they can conflict with the FLUX Non-Commercial License.
- Explain in the pull request why it is needed.

### 9.11 Documentation and images

- Update the README or other docs when behaviour, setup or settings change.
- Put README images in `assets/`. Prefer compressed JPG, WebP or SVG, and keep files small.
- To refresh the README screenshots, take screenshots of your running FLUX (desktop 1440x900, tablet 820x1180, phone 390x844, and the phone player in landscape 844x390) and run `node assets/tools/frame-screenshots.mjs <screenshots-dir>`. The script writes **SVG** files (`showcase.svg`, `home.svg`, ...) into `assets/`. The README links to **JPG** files, so do one of the following:
  1. Export each generated SVG to a JPG with the same name (for example `rsvg-convert -w 2400 assets/home.svg -o assets/home.jpg`, or open it in a browser and save a screenshot), or
  2. Change the image links in `README.md` from `.jpg` to `.svg`.
- The single-screen images in `assets/screens/` are plain screenshots. Save them as JPGs (about 1200 px wide for desktop, 440 px for phone) with the names the README uses: `home`, `browse`, `details`, `player`, `dashboard`, `usage`, `users`, `libraries`, `media`, `tablet-home`, `tablet-details`, `phone-home`, `phone-browse`, `phone-details`, `phone-player`.
- `assets/banner.jpg` and `assets/mobile.jpg` are composed by hand and are not generated by the script.
- Use original artwork or media you have the right to use. Do not commit real film posters, logos or screenshots showing copyrighted artwork to the repository.

---

## 10. Testing

### 10.1 What must pass before a pull request

| Check | Command |
| --- | --- |
| Frontend lint | `npm run lint --prefix web` |
| Frontend build | `npm run build` |
| Server tests | `npm test --prefix server` |
| Environment sanity | `npm run doctor` |
| App starts and the feature works | `npm run dev` |

There is no automated CI yet, so the checks above are your responsibility. Reviewers will also run your branch.

### 10.2 Server tests

Server tests use Node's built-in test runner (`node:test`). Put them in `server/tests/` and name them `*.test.js`. Run them with:

```bash
cd server
npm test
```

Example:

```js
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { parseFilename } = require("../metadata/nameParser");

test("parses a movie title, year and resolution from a filename", () => {
    const result = parseFilename("Night.Ferry.2026.1080p.WEB-DL.mkv");
    assert.equal(result.type, "movie");
    assert.equal(result.title, "Night Ferry");
    assert.equal(result.year, 2026);
    assert.equal(result.resolution, "1080p");
});

test("parses a series episode", () => {
    const result = parseFilename("Cold Harbor - S02E03.mkv");
    assert.equal(result.type, "series");
    assert.equal(result.season, 2);
    assert.equal(result.episode, 3);
});
```

Good candidates for tests: filename parsing, playback decisions, permission checks, config validation, IPTV parsing and helper functions. Please add a test with every bug fix when practical.

### 10.3 Manual test checklist by area

| Area | Check |
| --- | --- |
| **Auth** | Register, verify email, sign in, sign out, refresh, wrong password, pending/blocked/rejected accounts, Google sign-in if enabled |
| **Permissions** | Library access, adult gate, downloads, live TV, max quality, access expiry |
| **Library** | Add and remove a library, rescan, new file appears, renamed file, bad filename |
| **Metadata** | Match found, no match, wrong match, missing TMDB key |
| **Player** | Play, pause, seek, resume, speed, subtitles on and off, audio track switch, quality switch, fullscreen, keyboard shortcuts, touch gestures |
| **Live TV** | Import playlist, categories, channel switch, dead stream handling |
| **Dashboard** | Each page loads, admin-only access enforced, settings save and apply |
| **UI** | Desktop, tablet and phone widths, a dark and a light theme, keyboard navigation |
| **Docker** | Image builds, container starts, health check passes, volumes persist |

State in your pull request what you tested and on which browser, OS and device.

---

## 11. Commit messages

FLUX uses [Conventional Commits](https://www.conventionalcommits.org/).

```
<type>(<scope>): <short summary>

<optional body: what and why>

<optional footer: Closes #123>
```

**Types:** `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`

**Common scopes:** `auth`, `player`, `stream`, `transcoder`, `library`, `metadata`, `live`, `subtitles`, `notifications`, `dashboard`, `settings`, `ui`, `api`, `db`, `docker`, `launcher`, `docs`

Rules:

- Summary in the imperative mood ("add", not "added"), lowercase, no trailing period, about 72 characters or fewer.
- Explain **why** in the body when it is not obvious.
- Reference issues in the footer: `Closes #123`, `Fixes #123` or `Refs #123`.
- Mark breaking changes with `!` and a `BREAKING CHANGE:` footer.

Examples:

```
feat(player): add subtitle offset control

Lets users shift subtitle timing in 100 ms steps from the settings panel.

Closes #87
```

```
fix(transcoder): stop ffmpeg when the client disconnects mid-seek
```

```
docs: add reverse proxy example for nginx
```

```
feat(db)!: store watch progress per profile

BREAKING CHANGE: existing watch history is migrated to the default profile.
```

---

## 12. Pull requests

### 12.1 Rules

- Target the **`dev`** branch.
- One purpose per pull request. Keep it small enough to review in one sitting.
- The title follows the commit format, for example `feat(player): add subtitle offset control`.
- Link the issue with `Closes #123`.
- Include **screenshots or a short recording** for any UI change (desktop and phone if relevant).
- Do not include unrelated formatting changes, lockfile noise or generated files.
- Mark work in progress as a **Draft** pull request.
- Your branch must be up to date with `dev` and free of merge conflicts.

### 12.2 Pull request template

Copy this into the description:

```markdown
## Summary
What does this change do, and why?

## Related issue
Closes #

## Type of change
- [ ] Bug fix
- [ ] New feature
- [ ] Refactor / performance
- [ ] Documentation
- [ ] Database change (migration included)
- [ ] Breaking change

## How I tested it
- OS / browser / device:
- Steps:
- Media formats tried (if playback related):
- Hardware acceleration tested (if relevant):

## Screenshots or recording
(UI changes only)

## Checklist
- [ ] My branch is based on `dev` and this PR targets `dev`
- [ ] `npm run lint --prefix web` passes
- [ ] `npm run build` passes
- [ ] `npm test --prefix server` passes (and I added tests where practical)
- [ ] I followed the coding standards in CONTRIBUTING.md
- [ ] I updated docs where needed
- [ ] I did not commit secrets, media files or copyrighted assets
- [ ] I understand my contribution is under the FLUX Non-Commercial License
```

---

## 13. Code review

- A maintainer reviews every pull request. Expect questions and requested changes. This is normal and helps keep quality high.
- Reviews usually focus on correctness, security, performance, readability, consistency and whether the change fits the project direction.
- Be responsive. Pull requests with no activity for a long time may be closed, and can always be reopened.
- Maintainers may ask you to split a large change, add tests, or change the approach.
- Maintainers may merge using squash, so your pull request title and description become the final commit message. Write them well.
- A pull request may be declined if it does not fit the project scope. That is never personal, and the reasoning will be explained.

---

## 14. Reporting bugs

Search existing issues first, then open a new one with this information:

```markdown
**Describe the bug**
A clear description of what is wrong.

**Steps to reproduce**
1. Go to ...
2. Click ...
3. See error

**Expected behaviour**
What you thought would happen.

**Actual behaviour**
What actually happened.

**Environment**
- FLUX version / commit:
- Install method: launcher / Docker / other
- Server OS and Node version:
- FFmpeg version (`ffmpeg -version`):
- Hardware acceleration: none / QSV / VAAPI / NVENC (driver version)
- Browser and device:

**Media details (playback bugs)**
Container, video codec, audio codec, resolution. `ffprobe` output helps.

**Logs and screenshots**
Server log from Dashboard → Logs, browser console errors, screenshots.
```

**Remove secrets** (tokens, API keys, emails, private URLs) from logs and screenshots before posting.

---

## 15. Requesting features

Open an issue and describe:

1. **The problem** you are trying to solve (not only the solution).
2. **Your proposed solution** and alternatives you considered.
3. **Who benefits**, and how often.
4. **Impact on resources** (CPU, memory, disk) and on privacy or security, if any.

Features that fit FLUX well: better playback and transcoding, library management, admin tools, accessibility, performance, self-hosting convenience, and polish.

Features that will **not** be accepted:

- Anything intended to find, download, index or stream pirated or unlicensed content
- Features that bundle, host or link to copyrighted media
- Tracking, advertising or telemetry sent to third parties without clear opt-in
- Anything that enables commercial resale or hosting of FLUX as a paid service

---

## 16. Security issues

**Do not report security vulnerabilities in a public issue or pull request.**

Examples: authentication bypass, privilege escalation, token leaks, path traversal, injection, exposing another user's data, remote code execution through media or playlist parsing.

Instead:

1. Use GitHub's **private vulnerability reporting** on the repository (Security tab → Report a vulnerability) if it is available, or
2. Contact the maintainer privately through the contact details on their GitHub profile.

Include a clear description, steps to reproduce, the impact, and a suggested fix if you have one. Please give the maintainers reasonable time to fix the issue before you disclose it publicly.

---

## 17. Legal and licensing

### Your contribution

- By submitting a pull request you confirm that you wrote the contribution, or have the right to submit it, and that it does not infringe anyone's rights.
- You agree your contribution is provided under the terms of the **FLUX Non-Commercial License** in [LICENSE](./LICENSE), with no expectation of payment.
- Do not submit code copied from projects whose licenses are incompatible, from closed-source software, or generated in a way that violates someone else's license.

### FLUX is not for commercial use

FLUX is open source and free to use, study, modify and share for **non-commercial purposes only**. You may not sell it, offer it (or access to it) as a paid or ad-supported service, or bundle it into a commercial product.

If anyone uses FLUX in a way that breaks the license, including commercial use, resale, paid hosting or misuse of the software, **they do so entirely at their own risk and responsibility. The FLUX officials, maintainers and contributors are not responsible or liable for it.**

### Third-party content

FLUX does not provide, host or distribute media. Users are responsible for the content on their own servers and for obeying the laws that apply to them. Contributions must not add or promote ways to obtain unlicensed content.

TMDB data and images are used under TMDB's terms. FLUX is not endorsed or certified by TMDB.

---

## 18. Release process (maintainers)

1. Features and fixes are merged into **`dev`** through reviewed pull requests.
2. When `dev` is stable, a maintainer opens a pull request **`dev` → `main`**.
3. Before merging, the maintainer checks that:
   - `npm run build` and `npm run lint --prefix web` pass
   - `npm test --prefix server` passes
   - A clean install works through `npm start` and the setup wizard
   - The Docker image builds and starts
   - Docs and the version are up to date
4. The pull request is merged into `main` and a version tag and release notes are created.
5. `main` is merged back into `dev` if it received any hotfix directly.

**Hotfixes:** a critical bug on `main` can be fixed on a `fix/` branch created from `main`, merged into `main`, then merged back into `dev`.

---

## 19. Getting help

- **Questions about using FLUX:** open an issue with the question label or start a discussion if enabled.
- **Questions about contributing:** comment on the related issue or pull request.
- Before asking, check the README, this guide and existing issues.

---

## 20. Contributor checklist

Print this, or copy it. Before you click "Create pull request", confirm:

- [ ] I searched existing issues and pull requests
- [ ] I opened or commented on an issue for non-trivial work
- [ ] My branch was created from `dev` and my pull request targets `dev`
- [ ] My branch is rebased on the latest `dev`
- [ ] The change does one thing and is as small as it can be
- [ ] I followed the code style (4 spaces, double quotes, semicolons, theme tokens instead of hard-coded colours)
- [ ] Inputs are validated and permissions are checked on the server
- [ ] No secrets, media files or copyrighted assets are committed
- [ ] `npm run lint --prefix web`, `npm run build` and `npm test --prefix server` pass
- [ ] I tested manually and described how in the pull request
- [ ] I added screenshots for UI changes
- [ ] I updated docs, and the in-app license lists if I added a dependency
- [ ] My commits follow Conventional Commits
- [ ] I understand FLUX is non-commercial and my contribution is under the FLUX Non-Commercial License

Thank you for helping make FLUX better.
