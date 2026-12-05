#!/usr/bin/env node
"use strict";
/**
 * FLUX launcher — the only command you need to remember.
 *
 *   npm run dev             (or  node flux.js / flux.cmd / ./flux.sh)     development: API + web together, live reload
 *   npm run dev -- --server only the backend      npm run dev -- --web only the frontend      npm run dev -- --host (LAN, default on)
 *     while it runs, type  rs + Enter  = restart the server,  rw + Enter  = restart the web app,  r + Enter  = both
 *   node flux.js start      production: builds the web app if needed, then ONE process serves API + web
 *   node flux.js api        backend only (live reload)          node flux.js web     frontend only (Vite dev server)
 *   node flux.js setup      install + prepare the database, then stop
 *   node flux.js build      build the web app only
 *   node flux.js doctor     check Node, npm, FFmpeg, folders, ports — change nothing
 *   flags: --no-web (dev: API only)
 *
 * Needs only Node.js (no npm packages of its own). Every step is skipped when nothing changed:
 *   dependencies  → reinstalled only when package.json / package-lock.json changed or node_modules is missing
 *   Prisma client → generated only when missing or prisma/schema.prisma changed   (server/config/provision.js)
 *   database      → tables created only when missing, never destructive           (server/config/provision.js)
 *   web build     → rebuilt only when web/ sources changed
 * State lives in .flux/ (safe to delete — the next run simply re-checks everything).
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const cp = require("child_process");

const ROOT = __dirname;
const SERVER = path.join(ROOT, "server");
const WEB = path.join(ROOT, "web");
const STATE_DIR = path.join(ROOT, ".flux");
const STATE_FILE = path.join(STATE_DIR, "state.json");
const LOCK_FILE = path.join(STATE_DIR, "launcher.pid");
const IS_WIN = process.platform === "win32";

const args = process.argv.slice(2);
const command = (args.find((a) => !a.startsWith("--")) || "dev").toLowerCase();
const flag = (n) => args.includes(`--${n}`);

// ── output ──────────────────────────────────────────────────────────────────────────────────────────────────
const c = (n, s) => (process.stdout.isTTY || process.env.FORCE_COLOR ? `\x1b[${n}m${s}\x1b[0m` : s);
const say = (m) => console.log(`${c(90, "[launcher]")} ${m}`);
const ok = (m) => console.log(`  ${c(32, "✓")} ${m}`);
const warn = (m) => console.log(`  ${c(33, "!")} ${m}`);
const bad = (m) => console.log(`  ${c(31, "✗")} ${m}`);
function die(msg, code = 1) {
    console.error(`\n${c(41, " FLUX ")} ${msg}\n`);
    process.exit(code);
}

// ── state ───────────────────────────────────────────────────────────────────────────────────────────────────
function readState() {
    try {
        return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    } catch {
        return {};
    }
}
function writeState(patch) {
    const next = { ...readState(), ...patch };
    try {
        fs.mkdirSync(STATE_DIR, { recursive: true });
        fs.writeFileSync(STATE_FILE, JSON.stringify(next, null, 2));
    } catch {
        /* read-only checkout: everything still works, checks just repeat */
    }
}
const sha1 = (buf) => crypto.createHash("sha1").update(buf).digest("hex");
function hashFiles(files) {
    const h = crypto.createHash("sha1");
    for (const f of files) {
        try {
            h.update(f + "\0").update(fs.readFileSync(f));
        } catch {
            h.update(f + "\0missing");
        }
    }
    return h.digest("hex");
}
// cheap fingerprint of a source tree (path + size + mtime) — no file contents are read
function treeFingerprint(dirs, skip = /(^|[\\/])(node_modules|dist|\.git)([\\/]|$)/) {
    const h = crypto.createHash("sha1");
    const walk = (p) => {
        let st;
        try {
            st = fs.statSync(p);
        } catch {
            return;
        }
        if (st.isDirectory()) {
            for (const n of fs.readdirSync(p).sort()) if (!skip.test(n)) walk(path.join(p, n));
        } else h.update(`${p}|${st.size}|${Math.floor(st.mtimeMs)}\n`);
    };
    dirs.forEach(walk);
    return h.digest("hex");
}

// ── process helpers ─────────────────────────────────────────────────────────────────────────────────────────
// npm is a .cmd file on Windows: run it through cmd.exe instead of spawn's `shell` option (Node 24+ warns about that option when args are passed)
function npmArgs(list) {
    return IS_WIN ? [process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", ["npm", ...list].join(" ")]] : ["npm", list];
}
function runNpm(cwd, list) {
    const [cmd, a] = npmArgs(list);
    return cp.spawnSync(cmd, a, { cwd, stdio: "inherit", env: process.env }).status === 0;
}
function capture(cmd, cmdArgs, opts = {}) {
    try {
        const r = cp.spawnSync(cmd, cmdArgs, { encoding: "utf8", timeout: 8000, windowsHide: true, ...opts });
        if (r.error || r.status !== 0) return null;
        return (r.stdout || r.stderr || "").trim();
    } catch {
        return null;
    }
}
function probe(url, timeoutMs = 1500) {
    return new Promise((resolve) => {
        const req = http.get(url, { timeout: timeoutMs }, (res) => {
            let body = "";
            res.on("data", (d) => (body += d));
            res.on("end", () => resolve({ status: res.statusCode, body }));
        });
        req.on("timeout", () => req.destroy());
        req.on("error", () => resolve(null));
    });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function pidAlive(pid) {
    try {
        process.kill(pid, 0);
        return true;
    } catch (e) {
        return e.code === "EPERM";
    }
}
function lanAddress() {
    for (const list of Object.values(os.networkInterfaces()))
        for (const i of list || []) if (i.family === "IPv4" && !i.internal) return i.address;
    return null;
}
function readPort() {
    if (process.env.PORT) return process.env.PORT;
    try {
        const m = /^\s*PORT\s*=\s*(\d+)/m.exec(fs.readFileSync(path.join(SERVER, ".env"), "utf8"));
        if (m) return m[1];
    } catch {}
    return "5000";
}

// ── checks ──────────────────────────────────────────────────────────────────────────────────────────────────
function nodeSupported() {
    const [maj, min] = process.versions.node.split(".").map(Number);
    return (maj === 20 && min >= 19) || (maj === 22 && min >= 12) || maj >= 24;
}
function writable(dir) {
    try {
        fs.mkdirSync(dir, { recursive: true });
        const t = path.join(dir, `.w${process.pid}`);
        fs.writeFileSync(t, "");
        fs.rmSync(t);
        return true;
    } catch {
        return false;
    }
}
function ffHint() {
    if (IS_WIN) return "install:  winget install Gyan.FFmpeg   (then open a new terminal)";
    if (process.platform === "darwin") return "install:  brew install ffmpeg";
    return "install:  sudo apt install ffmpeg      (Docker image already includes it)";
}
// files the setup system and launcher need — a copy that lacks them crashes on start with "Cannot find module './configRegistry'" and similar
const REQUIRED_FILES = [
    "server/server.js", "server/supervisor.js", "server/package.json", "server/prisma/schema.prisma", "server/auth/prismaClient.js",
    "server/config/configManager.js", "server/config/configRegistry.js", "server/config/configDb.js", "server/config/configTests.js",
    "server/config/installService.js", "server/config/provision.js", "server/config/envExample.js", "server/scripts/preflight.js",
    "server/routes/system/setupRoutes.js", "server/routes/system/configRoutes.js", "server/routes/system/discoveryRoutes.js",
    "server/utils/system/routeRegistry.js", "web/package.json", "web/src/Setup/SetupWizard.jsx", "web/src/Setup/SetupGate.jsx",
];
function missingFiles() {
    return REQUIRED_FILES.filter((f) => !fs.existsSync(path.join(ROOT, ...f.split("/"))));
}
async function doctor({ strict }) {
    say("checking this machine…");
    let fatal = false;
    const missing = missingFiles();
    if (missing.length) {
        bad(`this copy of FLUX is incomplete — ${missing.length} file(s) missing, for example: ${missing.slice(0, 4).join(", ")}`);
        console.log("      Unzip the complete FLUX package (flux-complete.zip) over this folder, then run the same command again.");
        fatal = true;
    }
    if (nodeSupported()) ok(`Node.js ${process.versions.node}`);
    else {
        bad(`Node.js ${process.versions.node} is too old — FLUX needs 20.19+, 22.12+ or 24+  (https://nodejs.org)`);
        fatal = true;
    }
    const npmV = capture(...npmArgs(["--version"]));
    if (npmV) ok(`npm ${npmV}`);
    else {
        bad("npm was not found — it ships with Node.js (https://nodejs.org)");
        fatal = true;
    }
    for (const [name, env] of [
        ["ffmpeg", process.env.FFMPEG_PATH],
        ["ffprobe", process.env.FFPROBE_PATH],
    ]) {
        const v = capture(env || name, ["-version"]);
        if (v) ok(`${name}: ${v.split("\n")[0].slice(0, 60)}`);
        else warn(`${name} not found — transcoding / media info / thumbnails are disabled until it is installed.  ${ffHint()}`);
    }
    const dirs = [path.join(SERVER, "data"), process.env.HLS_TEMP_DIR ? path.resolve(SERVER, process.env.HLS_TEMP_DIR) : path.join(ROOT, "temp", "hls")];
    for (const d of dirs) writable(d) ? ok(`writable: ${path.relative(ROOT, d) || d}`) : (bad(`cannot write to ${d} — check permissions`), (fatal = true));
    const port = readPort();
    const h = await probe(`http://127.0.0.1:${port}/health`);
    if (h && h.status === 200) ok(`port ${port}: FLUX is already running`);
    else if (h) {
        bad(`port ${port} is used by another program — change PORT in server/.env`);
        fatal = true;
    } else ok(`port ${port} is free`);
    if (fatal && strict) die("Fix the ✗ items above, then run the same command again.");
    return !fatal;
}

// ── dependencies ────────────────────────────────────────────────────────────────────────────────────────────
function ensureDeps(dir, label) {
    const nm = path.join(dir, "node_modules");
    const lock = path.join(dir, "package-lock.json");
    const key = hashFiles([path.join(dir, "package.json"), lock]);
    const state = readState();
    const installed = fs.existsSync(path.join(nm, ".package-lock.json")) || (fs.existsSync(nm) && fs.readdirSync(nm).length > 3);
    if (installed && state[`deps:${label}`] === key) return ok(`${label}: dependencies up to date`);
    say(`${label}: installing dependencies${installed ? " (package files changed)" : " (first run — this takes a minute)"}…`);
    const flags = ["--no-audit", "--no-fund"];
    let done = false;
    if (!installed && fs.existsSync(lock)) done = runNpm(dir, ["ci", ...flags]);
    if (!done) done = runNpm(dir, ["install", ...flags]);
    if (!done) {
        die(
            `${label}: npm install failed.\n  • no internet?  • disk full?  • Node.js too old?  • antivirus blocking node_modules?\n  Read the npm message above, fix it, and run the same command again — nothing else is needed.`,
        );
    }
    writeState({ [`deps:${label}`]: key });
    ok(`${label}: dependencies installed`);
}

// ── database / Prisma client (single implementation: server/scripts/preflight.js → config/provision.js) ─────
function preflight() {
    const script = path.join(SERVER, "scripts", "preflight.js");
    if (!fs.existsSync(script)) return warn("server/scripts/preflight.js is missing — skipping database preparation");
    const r = cp.spawnSync(process.execPath, [script], { cwd: SERVER, stdio: "inherit", env: { ...process.env, FLUX_PREFLIGHT_DONE: "" } });
    if (r.status === 0) ok("database and Prisma client ready");
    else warn("database preparation reported a problem (message above) — FLUX will still try to start and show the details");
}

// ── web build ───────────────────────────────────────────────────────────────────────────────────────────────
// --host is already on in web/vite.config.js (host: true); passing it explicitly is accepted and harmless
function viteArgs() {
    return flag("host") ? ["--host"] : [];
}
function viteBin() {
    return path.join(WEB, "node_modules", "vite", "bin", "vite.js");
}
function buildWeb() {
    const dist = path.join(WEB, "dist", "index.html");
    if (process.env.FLUX_PREBUILT === "1" && fs.existsSync(dist)) return ok("web: using the pre-built app");
    const key = sha1(treeFingerprint([path.join(WEB, "src"), path.join(WEB, "public"), path.join(WEB, "index.html"), path.join(WEB, "vite.config.js")]) + hashFiles([path.join(WEB, "package-lock.json")]));
    if (fs.existsSync(dist) && readState()["build:web"] === key) return ok("web: build up to date");
    say("web: building the app (only when the sources changed)…");
    const r = cp.spawnSync(process.execPath, [viteBin(), "build"], { cwd: WEB, stdio: "inherit", env: process.env });
    if (r.status !== 0 || !fs.existsSync(dist)) die("web: build failed — read the message above.");
    writeState({ "build:web": key });
    ok("web: built");
}

// ── child processes ─────────────────────────────────────────────────────────────────────────────────────────
const children = [];
let shuttingDown = false;
// Every line of a child process gets a coloured label so the two streams can never be confused:
//   SERVER (orange) = the API · WEB (cyan) = the Vite dev server · requests are dimmed, errors red, warnings yellow.
const LABELS = { api: ["SERVER", "48;5;208;30"], web: ["WEB", "46;30"], flux: ["SERVER", "48;5;208;30"] }; // SERVER = orange, WEB = cyan
function badge(name) {
    const [label, code] = LABELS[name] || [name.toUpperCase(), "47;30"];
    const text = label.padEnd(6);
    return process.stdout.isTTY || process.env.FORCE_COLOR ? `${c(code, ` ${text} `)}${c(90, " │")}` : `[${text}] |`;
}
const REQUEST_LINE = /^\[\d{4}-\d\d-\d\dT[^\]]+\]\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s/;
function styleLine(line) {
    if (/(\b(error|fatal|failed|exception|ALERT|NEEDS YOUR FIX|crashed|EADDRINUSE)\b|✗)/i.test(line)) return c(31, line);
    if (/\b(warn|warning|deprecat)/i.test(line)) return c(33, line);
    if (REQUEST_LINE.test(line)) return c(90, line);
    return line;
}
let apiStopped = false; // the supervisor / nodemon said the server cannot run until something is fixed
function pipePrefixed(stream, prefix, out) {
    let buf = "";
    stream.on("data", (d) => {
        buf += d.toString();
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, i).replace(/\r$/, "");
            if (/NEEDS YOUR FIX|app crashed - waiting/.test(line)) apiStopped = true;
            out.write(`${prefix} ${styleLine(line)}\n`);
            buf = buf.slice(i + 1);
        }
    });
}
function launch(entry) {
    const { name, color, cmd, cmdArgs, opts } = entry;
    const child = cp.spawn(cmd, cmdArgs, { windowsHide: true, detached: !IS_WIN, ...opts, stdio: ["ignore", "pipe", "pipe"] });
    const tag = badge(name);
    pipePrefixed(child.stdout, tag, process.stdout);
    pipePrefixed(child.stderr, tag, process.stderr);
    entry.child = child;
    apiStopped = false;
    child.on("exit", (code) => {
        if (shuttingDown) return;
        if (entry.restarting) {
            entry.restarting = false;
            return void setTimeout(() => launch(entry), 400);
        }
        console.error(`${tag} process stopped (exit code ${code})`);
        shutdown(code || 1);
    });
    return child;
}
function spawnChild(name, color, cmd, cmdArgs, opts) {
    const entry = { name, color, cmd, cmdArgs, opts, child: null, restarting: false };
    children.push(entry);
    return launch(entry);
}
function restartChild(name) {
    const e = children.find((x) => x.name === name);
    if (!e) return say(`nothing called "${name}" is running in this window`);
    say(`restarting ${name}…`);
    e.restarting = true;
    if (e.child && e.child.exitCode === null) killTree(e.child);
    else launch(e);
}
// type in this terminal while dev runs:  rs = server · rw = web · r = both
function listenForCommands() {
    if (!process.stdin.isTTY) return;
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => {
        for (const line of String(d).split(/\r?\n/)) {
            const t = line.trim().toLowerCase();
            if (t === "rs") restartChild("api");
            else if (t === "rw") restartChild("web");
            else if (t === "r") {
                restartChild("api");
                restartChild("web");
            }
        }
    });
    process.stdin.resume();
}
function killTree(child) {
    if (!child || child.exitCode !== null || !child.pid) return;
    try {
        if (IS_WIN) cp.spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
        else process.kill(-child.pid, "SIGTERM");
    } catch {
        /* already gone */
    }
}
function shutdown(code = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    say("stopping…");
    for (const { child } of children) killTree(child);
    try {
        fs.rmSync(LOCK_FILE);
    } catch {}
    setTimeout(() => {
        for (const { child } of children) {
            try {
                if (!IS_WIN && child.exitCode === null) process.kill(-child.pid, "SIGKILL");
            } catch {}
        }
        process.exit(code);
    }, IS_WIN ? 300 : 4000).unref();
    if (IS_WIN) process.exit(code);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
process.on("SIGHUP", () => shutdown(0));

function takeLock() {
    try {
        fs.mkdirSync(STATE_DIR, { recursive: true });
        const old = parseInt(fs.readFileSync(LOCK_FILE, "utf8"), 10);
        if (old && old !== process.pid && pidAlive(old)) die(`FLUX is already running from this folder (launcher pid ${old}).\n  Open it in the browser, or stop that window first — a second copy would fight over the same ports and database.`, 0);
    } catch {}
    try {
        fs.writeFileSync(LOCK_FILE, String(process.pid));
    } catch {}
}

async function waitHealthy(port, ms = 60000) {
    const end = Date.now() + ms;
    while (Date.now() < end && !shuttingDown && !apiStopped) {
        const h = await probe(`http://127.0.0.1:${port}/health`);
        if (h && h.status === 200) return true;
        await sleep(700);
    }
    return false;
}
function banner(lines) {
    console.log(`\n${c(32, "  FLUX is ready")}`);
    for (const l of lines) console.log(`    ${l}`);
    console.log(`    ${c(90, "Fresh install? The setup wizard opens by itself (no .env needed). Ctrl+C stops everything.  rs + Enter restarts the server, rw + Enter the web app.")}\n`);
}

// ── commands ────────────────────────────────────────────────────────────────────────────────────────────────
// ── first run: tell the user where the setup wizard is ─────────────────────────────────────────
// asks the running API whether the first-time setup was finished (public endpoint, same one the web app uses)
async function firstRunCheck(apiPort, appBase) {
    const r = await probe(`http://127.0.0.1:${apiPort}/api/setup/status`, 4000);
    if (!r) return null;
    let body = null;
    try {
        body = JSON.parse(r.body);
    } catch {}
    if (r.status === 200 && body && body.installed === false) {
        const url = `${appBase}/setup`;
        say(c(33, `First run — nothing is configured yet. Open the setup wizard:  ${url}`));
        return url;
    }
    if (r.status === 200 && body && body.installed === true) return "installed";
    warn(`the setup check answered ${r.status}: ${(body && (body.error || body.message)) || r.body.slice(0, 160)} — the wizard cannot start until this is fixed (see the [api] lines above)`);
    return null;
}

async function prepare({ web, buildTheWeb }) {
    await doctor({ strict: true });
    ensureDeps(SERVER, "server");
    if (web) ensureDeps(WEB, "web");
    preflight();
    if (buildTheWeb) buildWeb();
}

async function dev() {
    takeLock();
    if (flag("web") && !flag("server")) return await webOnly(); // npm run dev -- --web
    const web = !(flag("server") || flag("no-web")) && process.env.FLUX_NO_WEB !== "1"; // npm run dev -- --server → backend only
    await prepare({ web, buildTheWeb: false });
    const port = readPort();
    const env = { ...process.env, FLUX_PREFLIGHT_DONE: "1", FORCE_COLOR: process.env.FORCE_COLOR || "" };

    const already = await probe(`http://127.0.0.1:${port}/health`);
    if (already && already.status === 200) warn(`the API is already running on port ${port} — reusing it (not starting a second copy)`);
    else {
        const nodemon = path.join(SERVER, "node_modules", "nodemon", "bin", "nodemon.js");
        if (!fs.existsSync(nodemon)) die("nodemon is missing from server/node_modules — delete server/node_modules and run again.");
        spawnChild("api", 35, process.execPath, [nodemon, "--exec", "node supervisor.js"], { cwd: SERVER, env });
    }
    if (web) {
        if (!fs.existsSync(viteBin())) die("vite is missing from web/node_modules — delete web/node_modules and run again.");
        spawnChild("web", 34, process.execPath, [viteBin(), ...viteArgs()], { cwd: WEB, env });
    }
    listenForCommands();
    if (!(await waitHealthy(port))) return warn(apiStopped ? "the API stopped — read the [api] lines above. Fix it, then save any server file (it restarts by itself) or press Ctrl+C and run again." : "the API did not answer /health within 60 s — see the [api] lines above");
    const lan = lanAddress();
    const webPort = 5173; // vite.config.js default; Vite prints the real address above if it had to pick another
    if (web) await firstRunCheck(port, `http://localhost:${webPort}`);
    banner(
        web
            ? [`App   http://localhost:${webPort}` + (lan ? `   ·   LAN  http://${lan}:${webPort}` : ""), `API   http://localhost:${port}`]
            : [`API   http://localhost:${port}` + (lan ? `   ·   LAN  http://${lan}:${port}` : "")],
    );
}

async function webOnly() {
    ensureDeps(WEB, "web");
    if (!fs.existsSync(viteBin())) die("vite is missing from web/node_modules — delete web/node_modules and run again.");
    const port = readPort();
    const h = await probe(`http://127.0.0.1:${port}/health`);
    if (!(h && h.status === 200)) warn(`the API is not running on port ${port} — start it in another terminal:  npm run dev -- --server`);
    spawnChild("web", 34, process.execPath, [viteBin(), ...viteArgs()], { cwd: WEB, env: process.env });
    listenForCommands();
    const lan = lanAddress();
    banner([`App   http://localhost:5173` + (lan ? `   ·   LAN  http://${lan}:5173` : "")]);
}

async function start() {
    takeLock();
    const prebuilt = process.env.FLUX_PREBUILT === "1" && fs.existsSync(path.join(WEB, "dist", "index.html"));
    await prepare({ web: !prebuilt, buildTheWeb: true });
    const port = readPort();
    const already = await probe(`http://127.0.0.1:${port}/health`);
    if (already && already.status === 200) die(`FLUX is already running on port ${port}.`, 0);
    const env = { ...process.env, NODE_ENV: "production", FLUX_PREFLIGHT_DONE: "1" };
    spawnChild("flux", 32, process.execPath, ["supervisor.js"], { cwd: SERVER, env });
    if (!(await waitHealthy(port))) return warn(apiStopped ? "FLUX stopped — read the [flux] lines above, fix it and run again." : "FLUX did not answer /health within 60 s — see the [flux] lines above");
    const lan = lanAddress();
    await firstRunCheck(port, `http://localhost:${port}`);
    banner([`App   http://localhost:${port}` + (lan ? `   ·   LAN  http://${lan}:${port}` : "")]);
}

(async () => {
    try {
        switch (command) {
            case "dev":
                return await dev();
            case "api":
            case "server":
                args.push("--no-web");
                return await dev();
            case "web":
            case "frontend":
                return await webOnly();
            case "start":
            case "prod":
            case "production":
                return await start();
            case "setup":
                await prepare({ web: true, buildTheWeb: false });
                return ok("setup finished — start FLUX with:  node flux.js");
            case "build":
                await doctor({ strict: true });
                ensureDeps(WEB, "web");
                buildWeb();
                return;
            case "doctor":
                process.exit((await doctor({ strict: false })) ? 0 : 1);
                break;
            default:
                console.log("usage: node flux.js [dev|api|web|start|setup|build|doctor]");
                process.exit(2);
        }
    } catch (e) {
        die(e && e.stack ? e.stack : String(e));
    }
})();
