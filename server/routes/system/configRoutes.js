"use strict";

/**
 * routes/system/configRoutes.js — mounted at /api/config. ADMIN ONLY.
 *
 * Every route passes: authenticateJWT (valid, live session) → requireApprovedUser (verified + approved)
 * → requireRole("admin"). Sensitive actions (credentials, network, sign-in rules, removals, migration,
 * restart, import) additionally need the Configuration PIN, supplied either in the body ({pin}) or as a
 * 5-minute unlock token (X-Flux-Config-Unlock) obtained from POST /pin/verify. Secrets never leave the
 * server: responses carry only "configured" + a fixed mask.
 */

const express = require("express");
const fs = require("fs");
const fsp = fs.promises;
const path = require("path");
const os = require("os");
const cm = require("../../config/configManager");
const tests = require("../../config/configTests");
const { REGISTRY, BY_KEY, GROUPS, CATEGORIES } = require("../../config/configRegistry");
const install = require("../../config/installService");
const { authenticateJWT } = require("../../auth/middleware/authenticateJWT");
const { requireApprovedUser } = require("../../auth/middleware/requireApprovedUser");
const { requireRole } = require("../../auth/middleware/requireRole");
const { rateLimit } = require("../../auth/middleware/rateLimit");
const prisma = require("../../auth/prismaClient");

const router = express.Router();
const MIN = 60 * 1000;
const ConfigError = cm.ConfigError;

router.use(authenticateJWT, requireApprovedUser, requireRole("admin"));
router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});
router.use((req, res, next) => (cm.isInstalled() ? next() : res.status(503).json({ error: "Installation is not complete.", code: "NOT_INSTALLED" })));

// ─── helpers ─────────────────────────────────────────────────────────────────
const wrap = (fn) => async (req, res) => {
    try {
        const out = await fn(req, res);
        if (!res.headersSent) res.json(out ?? { ok: true });
    } catch (e) {
        if (e instanceof ConfigError) return res.status(e.status).json({ error: e.message, code: e.code, fields: e.fields });
        console.error("[Config API]", req.method, req.path, e.message);
        res.status(500).json({ error: "The request could not be completed" });
    }
};

async function requirePin(req, res, next) {
    const token = req.get("x-flux-config-unlock");
    if (token && cm.checkUnlockToken(token, req.user.id, req.sessionId)) return next();
    if (!cm.hasPin()) return res.status(403).json({ error: "Set a Configuration PIN first.", code: "PIN_NOT_SET" });
    const pin = req.body?.pin;
    if (pin === undefined || pin === "") return res.status(403).json({ error: "Enter your Configuration PIN to continue.", code: "PIN_REQUIRED" });
    const r = await cm.verifyPin(pin, { actorId: req.user.id });
    if (r.ok) return next();
    if (r.code === "PIN_LOCKED") return res.status(429).set("Retry-After", String(r.retryAfterSec)).json({ error: "Too many wrong PINs. Try again later.", code: "PIN_LOCKED", retryAfterSec: r.retryAfterSec });
    return res.status(403).json({ error: "Incorrect PIN.", code: "PIN_INVALID", attemptsLeft: r.attemptsLeft });
}
const NETWORK = new Set(["PORT", "SERVER_HOST", "SERVER_BASE_URL", "ALLOWED_ORIGINS"]);
function isSensitiveKey(key) {
    const d = BY_KEY.get(key);
    if (!d) return true;
    return d.secret || ["email", "google", "firebase"].includes(d.group) || key.startsWith("AUTH_") || NETWORK.has(key) || key === "HWACCEL" && false;
}
// A PIN is required when the body touches a sensitive key; harmless edits (names, tuning, toggles) are not gated.
function pinIfSensitive(req, res, next) {
    const keys = Object.keys(req.body?.changes || {});
    return keys.some(isSensitiveKey) ? requirePin(req, res, next) : next();
}
const heavy = rateLimit({ name: "config-heavy", max: 40, windowMs: 10 * MIN });
const testLimit = rateLimit({ name: "config-test", max: 30, windowMs: 10 * MIN, keyFn: (req) => req.user?.id });
const pinLimit = rateLimit({ name: "config-pin", max: 20, windowMs: 15 * MIN, keyFn: (req) => [req.ip, req.user?.id] });

const clean = (body) => {
    const { pin, ...rest } = body || {};
    return rest;
};
const ago = (iso) => (iso ? new Date(iso).toISOString() : null);

// ─── overview (header cards) ─────────────────────────────────────────────────
router.get(
    "/overview",
    wrap(async () => {
        const inst = cm.getInstall();
        const sum = cm.integrationSummary();
        const pending = cm.restartPendingKeys();
        return {
            server: { online: true, version: require("../../package.json").version, uptimeSec: Math.round(process.uptime()) },
            integrations: { configured: sum.configured, total: sum.total },
            pending: { count: pending.length, keys: pending.map((k) => BY_KEY.get(k)?.label || k) },
            configuration: { version: inst?.configVersion ?? 0, updatedAt: inst?.updatedAt },
            pinSet: cm.hasPin(),
            store: cm.status(),
            install: { status: inst?.status || "incomplete", completedAt: inst?.completedAt || null, legacy: !!inst?.legacy, createdAt: inst?.createdAt || null },
            // dot colour per tab: ok | attention | none
            tabs: await tabStatus(),
        };
    }),
);
async function tabStatus() {
    const pend = new Set(cm.restartPendingKeys().map((k) => BY_KEY.get(k)?.category));
    const st = {};
    for (const c of CATEGORIES) st[c] = pend.has(c) ? "attention" : "ok";
    const emailOk = cm.emailProviderConfigured();
    st.email = emailOk ? "ok" : "attention";
    const meta = cm.integrationStatus("tmdb").configured;
    st.metadata = meta ? "ok" : "attention";
    st.authentication = cm.integrationStatus("google").configured ? (await lastOk("google")) ? "ok" : "attention" : st.authentication;
    st.notifications = cm.integrationStatus("firebase").configured ? "ok" : "attention";
    st.security = cm.hasPin() && cm.status().ready ? "ok" : "attention";
    st.general = "none";
    st.advanced = "none";
    return st;
}
const lastOk = async (t) => !!(await cm.getTestResult(t))?.ok;

// ─── security panel + administrator info ────────────────────────────────────
router.get(
    "/security",
    wrap(async () => {
        const inst = cm.getInstall();
        const st = cm.status();
        return {
            pin: { set: cm.hasPin(), changedAt: inst?.pinSetAt || null, locked: !!(inst?.pinLockedUntil && inst.pinLockedUntil > new Date()), lockedUntil: inst?.pinLockedUntil || null, maxAttempts: cm._.PIN_MAX_FAILS },
            encryption: { enabled: st.ready, algorithm: "AES-256-GCM", storage: st.ready ? "Healthy" : "Unavailable", masterKey: { ok: "Available", created: "Available", env: "Available (environment)", missing: "Missing", invalid: "Invalid", unknown: "Unknown" }[st.masterKey] || "Unknown", masterKeyOk: ["ok", "created", "env"].includes(st.masterKey) },
            access: { adminOnly: true, pinRequired: cm.hasPin(), recentAuth: true, lockAfter: cm._.PIN_MAX_FAILS },
            jwt: { configured: cm.describe("JWT_SECRET").configured, source: cm.describe("JWT_SECRET").sourceLabel },
        };
    }),
);
router.get(
    "/admin-info",
    wrap(async (req) => {
        const inst = cm.getInstall();
        const me = await prisma.user.findUnique({ where: { id: req.user.id }, select: { email: true, role: true, status: true } });
        const adminEnv = cm.describe("ADMIN_EMAIL");
        return {
            initialAdministrator: inst?.initialAdminEmail || (adminEnv.configured ? adminEnv.value : null),
            currentAdministrator: me?.email || null,
            role: me?.role || "admin",
            status: me?.status === "approved" ? "Active" : me?.status || "Active",
            emailSource: adminEnv.configured ? adminEnv.sourceLabel : "Set during installation",
            emailManagedByEnvironment: adminEnv.source === "env" && adminEnv.configured,
        };
    }),
);

// ─── settings read ───────────────────────────────────────────────────────────
router.get(
    "/settings",
    wrap(async (req) => {
        const category = String(req.query.category || "");
        if (category && !CATEGORIES.includes(category)) throw new ConfigError("Unknown category", { status: 404 });
        const items = category ? cm.listByCategory(category) : cm.listAll();
        const groups = {};
        for (const g of Object.keys(GROUPS)) {
            if (category && !GROUPS[g].keys.some((k) => BY_KEY.get(k).category === category)) continue;
            const s = cm.integrationStatus(g);
            const t = await cm.getTestResult(g);
            groups[g] = { ...s, test: t ? { ok: t.ok, at: t.at, message: t.message, lastOkAt: t.lastOkAt || null } : null };
        }
        return { category, items, groups, restartRequired: cm.restartPendingKeys() };
    }),
);

// ─── settings write ──────────────────────────────────────────────────────────
router.patch(
    "/settings",
    heavy,
    pinIfSensitive,
    wrap(async (req) => {
        const { changes, category } = clean(req.body);
        if (!changes || typeof changes !== "object" || Array.isArray(changes)) throw new ConfigError("changes is required", { status: 400 });
        const res = await cm.setMany(changes, { actorId: req.user.id, category: category && CATEGORIES.includes(category) ? category : BY_KEY.get(Object.keys(changes)[0])?.category || "general" });
        return { ...res, items: category && CATEGORIES.includes(category) ? cm.listByCategory(category) : undefined };
    }),
);
router.post(
    "/settings/remove",
    heavy,
    requirePin,
    wrap(async (req) => {
        const { group, keys } = clean(req.body);
        const out = group ? await cm.removeGroup(group, { actorId: req.user.id }) : await cm.remove(keys || [], { actorId: req.user.id });
        if (group) await cm.clearTestResult(group);
        return out;
    }),
);

// ─── migration / source table ────────────────────────────────────────────────
router.get("/env-status", wrap(async () => ({ items: cm.envStatus(), install: { migration: cm._.safeJson(cm.getInstall()?.migrationJson, {}) } })));
router.post("/migrate", heavy, requirePin, wrap(async (req) => ({ report: await cm.migrateEnv({ actorId: req.user.id }), items: cm.envStatus() })));

// ─── PIN ─────────────────────────────────────────────────────────────────────
router.post(
    "/pin/verify",
    pinLimit,
    wrap(async (req, res) => {
        if (!cm.hasPin()) return res.status(403).json({ error: "Set a Configuration PIN first.", code: "PIN_NOT_SET" });
        const r = await cm.verifyPin(req.body?.pin, { actorId: req.user.id });
        if (!r.ok) {
            const locked = r.code === "PIN_LOCKED";
            return res.status(locked ? 429 : 403).json({ error: locked ? "Too many wrong PINs. Try again later." : "Incorrect PIN.", code: r.code, retryAfterSec: r.retryAfterSec, attemptsLeft: r.attemptsLeft });
        }
        const t = cm.makeUnlockToken(req.user.id, req.sessionId);
        return { unlockToken: t.token, expiresAt: t.expiresAt };
    }),
);
router.post(
    "/pin/change",
    pinLimit,
    wrap(async (req, res) => {
        const r = await cm.changePin(req.body?.currentPin, req.body?.newPin, { actorId: req.user.id });
        if (!r.ok) return res.status(r.code === "PIN_LOCKED" ? 429 : 403).json({ error: r.code === "PIN_LOCKED" ? "Too many wrong PINs. Try again later." : "Incorrect current PIN.", code: r.code, retryAfterSec: r.retryAfterSec });
        return { ok: true };
    }),
);
// Existing installations that pre-date the PIN: the administrator proves their identity with the account password.
router.post(
    "/pin/setup",
    pinLimit,
    wrap(async (req, res) => {
        if (cm.hasPin()) throw new ConfigError("A PIN is already set. Use Change PIN.", { status: 409 });
        const argon2 = require("argon2");
        const user = await prisma.user.findUnique({ where: { id: req.user.id } });
        const ok = user?.passwordHash && typeof req.body?.password === "string" && (await argon2.verify(user.passwordHash, req.body.password).catch(() => false));
        if (!ok) throw new ConfigError("Your account password is incorrect.", { status: 403, code: "PASSWORD_INVALID" });
        await cm.setPin(req.body?.newPin, { actorId: req.user.id, initial: true });
        return { ok: true };
    }),
);

// ─── connection tests ────────────────────────────────────────────────────────
const TEST_TARGETS = { email: "email", tmdb: "tmdb", omdb: "omdb", google: "google", firebase: "firebase", ffmpeg: "ffmpeg" };
router.post(
    "/test/:target",
    testLimit,
    wrap(async (req) => {
        const target = TEST_TARGETS[req.params.target];
        if (!target) throw new ConfigError("Unknown test", { status: 404 });
        const cand = clean(req.body).candidate || null;
        let result;
        if (target === "email") result = await require("../../auth/services/emailService").verifyConnection(cand ? emailCandidate(cand) : null);
        else result = await tests.run(target, cand);
        await cm.saveTestResult(target, result);
        await cm.audit({ actorId: req.user.id, category: BY_KEY.get(GROUPS[target]?.keys[0] || "SERVER_NAME")?.category || "streaming", action: "test", result: result.ok ? "success" : "failed", summary: `${GROUPS[target]?.label || "FFmpeg"} connection test ${result.ok ? "passed" : "failed"}` });
        return { ...result, test: await cm.getTestResult(target) };
    }),
);
function emailCandidate(c) {
    return { provider: c.provider, host: c.host, port: c.port, user: c.user, pass: c.pass, security: c.security, from: c.from, fromName: c.fromName, resendKey: c.resendKey };
}
router.post(
    "/email/test-send",
    testLimit,
    wrap(async (req) => {
        const to = String(clean(req.body).to || req.user.email).trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) throw new ConfigError("Enter a valid email address", { status: 422 });
        const r = await require("../../auth/services/emailService").sendTestEmail(to);
        const result = { ok: r.success === true && !r.fallback, message: r.success && !r.fallback ? `Delivered to ${to}` : r.error || "No email provider is configured", detail: { to } };
        await cm.saveTestResult("email-send", result);
        await cm.audit({ actorId: req.user.id, category: "email", action: "test_email", result: result.ok ? "success" : "failed", summary: "Test email sent" });
        return { ...result, test: await cm.getTestResult("email-send") };
    }),
);

// ─── firebase ────────────────────────────────────────────────────────────────
function firebaseInfo() {
    const d = cm.describe("FIREBASE_SERVICE_ACCOUNT_JSON");
    const p = cm.describe("FIREBASE_SERVICE_ACCOUNT_PATH");
    let method = null;
    let projectId = null;
    try {
        if (cm.get("FIREBASE_SERVICE_ACCOUNT_JSON")) {
            method = d.source === "env" ? "env-json" : "dashboard";
            let t = cm.get("FIREBASE_SERVICE_ACCOUNT_JSON").trim();
            if (!t.startsWith("{")) t = Buffer.from(t, "base64").toString("utf8");
            projectId = JSON.parse(t).project_id || null;
        } else if (cm.get("FIREBASE_SERVICE_ACCOUNT_PATH")) {
            method = "env-path";
            const fp = cm.get("FIREBASE_SERVICE_ACCOUNT_PATH");
            const abs = path.isAbsolute(fp) ? fp : path.resolve(__dirname, "..", "..", fp);
            if (fs.existsSync(abs)) projectId = JSON.parse(fs.readFileSync(abs, "utf8")).project_id || null;
            else method = "env-path-missing";
        }
    } catch {
        projectId = null;
    }
    const push = require("../../services/pushService").getStatus();
    return {
        configured: !!method && method !== "env-path-missing",
        method,
        projectId,
        precedence: "A service-account JSON (dashboard or FIREBASE_SERVICE_ACCOUNT_JSON) is used before FIREBASE_SERVICE_ACCOUNT_PATH.",
        bothConfigured: !!cm.get("FIREBASE_SERVICE_ACCOUNT_JSON") && !!cm.get("FIREBASE_SERVICE_ACCOUNT_PATH"),
        fileName: method === "dashboard" ? "service-account.json" : method === "env-path" ? path.basename(cm.get("FIREBASE_SERVICE_ACCOUNT_PATH") || "") : null,
        managed: { json: d.sourceLabel, path: p.configured ? p.sourceLabel : null },
        push: { state: push.state, reason: push.reason },
    };
}
router.get("/firebase", wrap(async () => ({ ...firebaseInfo(), test: await cm.getTestResult("firebase") })));
router.post(
    "/firebase/upload",
    heavy,
    requirePin,
    wrap(async (req) => {
        const json = clean(req.body).serviceAccountJson;
        const v = require("../../config/configRegistry").validators.vServiceAccount(json);
        if (!v.ok) throw new ConfigError(v.error, { status: 422, fields: { FIREBASE_SERVICE_ACCOUNT_JSON: v.error } });
        const t = await tests.run("firebase", { FIREBASE_SERVICE_ACCOUNT_JSON: v.value }); // never replace a working config with a broken one
        if (!t.ok) throw new ConfigError(`Not saved — ${t.message}`, { status: 422, fields: { FIREBASE_SERVICE_ACCOUNT_JSON: t.message } });
        await cm.setMany({ FIREBASE_SERVICE_ACCOUNT_JSON: v.value }, { actorId: req.user.id, category: "notifications" });
        await cm.saveTestResult("firebase", t);
        return { ...firebaseInfo(), test: await cm.getTestResult("firebase") };
    }),
);
router.post(
    "/firebase/test-notification",
    testLimit,
    wrap(async (req) => {
        const push = require("../../services/pushService");
        if (!push.init()) return { ok: false, message: push.getStatus().message || "Firebase is not configured" };
        const devices = await prisma.pushDevice.findMany({ where: { userId: req.user.id, isActive: true } });
        if (!devices.length) return { ok: false, message: "Firebase is ready, but this account has no registered browser/device. Enable push in your own notification settings first." };
        const r = await push.sendToDevices(devices, { title: "FLUX test notification", body: "Push delivery is working.", type: "system", url: "/dashboard/settings" });
        const result = { ok: r.sent > 0, message: r.sent > 0 ? `Delivered to ${r.sent} device(s)` : "Firebase accepted the request but no device received it", detail: r };
        await cm.saveTestResult("firebase-notify", result);
        await cm.audit({ actorId: req.user.id, category: "notifications", action: "test_notification", result: result.ok ? "success" : "failed", summary: "Test notification sent" });
        return result;
    }),
);

// ─── streaming (FFmpeg + hardware) ───────────────────────────────────────────
router.get(
    "/streaming",
    wrap(async () => {
        const ff = await tests.run("ffmpeg");
        const hw = require("../../utils/streaming/hwAccel");
        let detected = null;
        try {
            detected = (await hw.detect()).type;
        } catch {
            detected = null;
        }
        const probe = hwProbeCache;
        const selected = cm.get("HWACCEL") || null;
        return {
            ffmpeg: { available: !!ff.detail?.available, version: ff.detail?.version || null, path: ff.detail?.path || null, test: await cm.getTestResult("ffmpeg") },
            hardware: { selected, active: detected, options: hwOptions(probe, detected) },
            platform: process.platform,
        };
    }),
);
let hwProbeCache = null;
const HW_LABELS = { qsv: ["Intel Quick Sync (QSV)", "Selected for transcoding"], vaapi: ["VAAPI", "Linux acceleration"], nvenc: ["NVIDIA NVENC", "NVIDIA GPU encoding"], amf: ["AMD AMF", "AMD GPU encoding (Windows)"], videotoolbox: ["Apple VideoToolbox", "macOS acceleration"], v4l2m2m: ["V4L2 M2M", "ARM single-board computers"], cpu: ["CPU software encoding", "Always available"] };
const HW_PLATFORM = { win32: ["qsv", "nvenc", "amf"], linux: ["qsv", "vaapi", "nvenc", "v4l2m2m"], darwin: ["videotoolbox"] };
function hwOptions(probe, active) {
    const list = [...(HW_PLATFORM[process.platform] || []), "cpu"];
    return list.map((id) => ({ id, label: HW_LABELS[id][0], hint: HW_LABELS[id][1], detected: id === "cpu" ? true : probe ? !!probe[id] : id === active ? true : null }));
}
router.post(
    "/streaming/probe-hardware",
    heavy,
    wrap(async (req) => {
        const hw = require("../../utils/streaming/hwAccel");
        hwProbeCache = await hw.probeAll();
        await cm.audit({ actorId: req.user.id, category: "streaming", action: "probe_hardware", summary: "Hardware acceleration scan" });
        return { options: hwOptions(hwProbeCache, null) };
    }),
);

// ─── storage & cache ─────────────────────────────────────────────────────────
const GB = 1024 ** 3;
async function dirSize(dir, cap = 300000) {
    let total = 0;
    let n = 0;
    const stack = [dir];
    while (stack.length && n < cap) {
        const d = stack.pop();
        let ents;
        try {
            ents = await fsp.readdir(d, { withFileTypes: true });
        } catch {
            continue;
        }
        for (const e of ents) {
            const p = path.join(d, e.name);
            if (e.isDirectory()) stack.push(p);
            else {
                n++;
                try {
                    total += (await fsp.stat(p)).size;
                } catch {
                    /* gone */
                }
            }
        }
    }
    return total;
}
const normP = (p) => path.resolve(p).replace(/\\/g, "/").toLowerCase();
function diskFor(folder, disks) {
    const t = normP(folder);
    let best = null;
    for (const d of disks) {
        const m = (d.mount || "").replace(/\\/g, "/").toLowerCase().replace(/\/+$/, "");
        if ((t === m || t.startsWith(m + "/")) && (!best || m.length > best.m.length)) best = { d, m };
    }
    return best?.d || null;
}
const THUMBS = path.join(__dirname, "..", "..", "data", "media", "thumbnails");
function cachePaths() {
    const files = [];
    if (cm.get("FFPROBE_CACHE_FILE")) files.push(path.resolve(cm.get("FFPROBE_CACHE_FILE")));
    return { dirs: [THUMBS], files };
}
router.get(
    "/storage",
    wrap(async () => {
        const si = require("systeminformation");
        const { readFolders } = require("../../controllers/media/libraryController");
        const [folders, disks] = await Promise.all([readFolders().catch(() => []), si.fsSize().catch(() => [])]);
        const alertPct = parseFloat(cm.get("STORAGE_ALERT_PERCENT") ?? "90");
        const minFree = parseFloat(cm.get("STORAGE_ALERT_MIN_FREE_GB") ?? "20");
        const seen = new Set();
        let used = 0;
        let avail = 0;
        const directories = [];
        for (const f of folders) {
            const disk = diskFor(f.path, disks);
            const dsk = disk ? { used: disk.used, available: disk.available ?? disk.size - disk.used, size: disk.size, pct: disk.use } : null;
            if (disk && !seen.has(disk.mount)) {
                seen.add(disk.mount);
                used += dsk.used;
                avail += dsk.available;
            }
            const low = dsk && (dsk.pct >= alertPct || (minFree > 0 && dsk.available / GB < minFree));
            directories.push({ id: f.id, label: f.label || null, path: f.path, used: dsk?.used ?? null, available: dsk?.available ?? null, percent: dsk?.pct ?? null, status: !dsk ? "unknown" : low ? "low" : "monitoring" });
        }
        const { dirs, files } = cachePaths();
        let cacheBytes = 0;
        for (const d of dirs) cacheBytes += await dirSize(d);
        for (const f of files) cacheBytes += await fsp.stat(f).then((s) => s.size).catch(() => 0);
        const transcoder = require("../../utils/streaming/transcoderService");
        const tempBytes = await dirSize(transcoder.TEMP_DIR);
        const last = await cm.getTestResult("cleanup");
        return {
            totals: { used, available: avail },
            directories,
            lowCount: directories.filter((d) => d.status === "low").length,
            monitoring: { enabled: true, intervalMs: parseInt(cm.get("STORAGE_CHECK_INTERVAL_MS") ?? "1800000", 10), alertPercent: alertPct, minFreeGb: minFree },
            cache: { bytes: cacheBytes, directory: THUMBS, tempBytes, tempDirectory: transcoder.TEMP_DIR, lastCleanup: last?.at || null },
        };
    }),
);
router.post(
    "/storage/clean-temp",
    heavy,
    wrap(async (req) => {
        const transcoder = require("../../utils/streaming/transcoderService");
        const active = new Set(transcoder.getSessionStats().map((s) => s.id));
        let removed = 0;
        let freed = 0;
        let ents = [];
        try {
            ents = await fsp.readdir(transcoder.TEMP_DIR, { withFileTypes: true });
        } catch {
            /* nothing there */
        }
        for (const e of ents) {
            if (!e.isDirectory() || active.has(e.name)) continue; // never touch a live stream
            const p = path.join(transcoder.TEMP_DIR, e.name);
            const size = await dirSize(p);
            await fsp.rm(p, { recursive: true, force: true }).then(() => {
                removed++;
                freed += size;
            }).catch(() => {});
        }
        await cm.saveTestResult("cleanup", { ok: true, message: "Temporary files cleaned" });
        await cm.audit({ actorId: req.user.id, category: "storage", action: "clean_temp", summary: `Temporary files cleaned (${removed} folders)` });
        return { removed, freedBytes: freed, skippedActive: active.size };
    }),
);
router.post(
    "/storage/clear-cache",
    heavy,
    wrap(async (req) => {
        let freed = 0;
        const { dirs, files } = cachePaths();
        for (const d of dirs) {
            freed += await dirSize(d);
            await fsp.rm(d, { recursive: true, force: true }).catch(() => {});
            await fsp.mkdir(d, { recursive: true }).catch(() => {});
        }
        for (const f of files) {
            freed += await fsp.stat(f).then((s) => s.size).catch(() => 0);
            await fsp.rm(f, { force: true }).catch(() => {});
        }
        require("../../utils/media/mediaCache").invalidateAll(); // the library scan cache — rebuilt on the next request
        await cm.saveTestResult("cleanup", { ok: true, message: "Cache cleared" });
        await cm.audit({ actorId: req.user.id, category: "storage", action: "clear_cache", summary: "Cache cleared" });
        return { freedBytes: freed };
    }),
);

// ─── server info / restart ───────────────────────────────────────────────────
const supervised = () => typeof process.send === "function";
const inDocker = () => fs.existsSync("/.dockerenv");
router.get(
    "/server",
    wrap(async () => ({
        online: true,
        uptimeSec: Math.round(process.uptime()),
        version: require("../../package.json").version,
        node: process.version,
        platform: `${process.platform} ${os.release()}`,
        pid: process.pid,
        detectedAddress: install.detectedAddress(),
        listening: { host: process.env.SERVER_HOST || "0.0.0.0", port: parseInt(process.env.PORT || "5000", 10) },
        restartSupported: supervised() || inDocker(),
        restartMode: supervised() ? "supervisor" : inDocker() ? "container" : "manual",
        pending: cm.restartPendingKeys().map((k) => ({ key: k, label: BY_KEY.get(k)?.label || k })),
    })),
);
router.post(
    "/restart",
    heavy,
    requirePin,
    wrap(async (req, res) => {
        if (!(supervised() || inDocker())) return { restarting: false, reason: "manual", message: "FLUX is not running under its supervisor or a container, so it cannot restart itself. Restart the process manually." };
        await cm.audit({ actorId: req.user.id, category: "server", action: "restart", summary: "Server restart requested" });
        res.json({ restarting: true });
        setTimeout(() => {
            global.__fluxRestartRequested = true;
            process.emit("SIGTERM"); // runs the normal graceful shutdown; exits 75 so the supervisor / container restarts it
        }, 400);
    }),
);

// ─── audit log ───────────────────────────────────────────────────────────────
router.get(
    "/audit",
    wrap(async (req) => {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const size = Math.min(50, Math.max(5, parseInt(req.query.pageSize, 10) || 8));
        const days = Math.min(365, Math.max(1, parseInt(req.query.days, 10) || 30));
        const category = String(req.query.category || "");
        const result = String(req.query.result || "");
        const q = String(req.query.q || "").trim().toLowerCase();
        const rows = await prisma.auditEvent.findMany({ where: { action: { startsWith: "config." } } });
        const since = Date.now() - days * 86400000;
        let list = rows
            .filter((r) => new Date(r.createdAt).getTime() >= since)
            .map((r) => {
                let d = {};
                try {
                    d = JSON.parse(r.detailJson);
                } catch {
                    /* ignore */
                }
                return { id: r.id, at: r.createdAt, actorId: r.actorId, category: d.category || r.targetLabel || "security", action: d.summary || r.action.replace("config.", ""), result: d.result === "failed" ? "failed" : "success" };
            })
            .filter((r) => (!category || r.category === category) && (!result || r.result === result) && (!q || r.action.toLowerCase().includes(q)))
            .sort((a, b) => new Date(b.at) - new Date(a.at));
        const total = list.length;
        list = list.slice((page - 1) * size, page * size);
        const ids = [...new Set(list.map((r) => r.actorId).filter(Boolean))];
        const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } } }) : [];
        const email = new Map(users.map((u) => [u.id, u.email]));
        return { total, page, pageSize: size, entries: list.map((r) => ({ ...r, administrator: email.get(r.actorId) || (r.actorId ? "Removed user" : "System") })) };
    }),
);

// ─── diagnostics / import / export ───────────────────────────────────────────
router.get("/diagnostics", wrap(async () => cm.diagnostics()));
router.post(
    "/diagnostics/run",
    heavy,
    wrap(async (req) => {
        const d = cm.diagnostics();
        const ff = await tests.run("ffmpeg");
        d.checks = [
            { name: "Configuration validation", ok: d.passed },
            { name: "Secret storage", ok: ["ok", "created", "env"].includes(cm.status().masterKey) },
            { name: "FFmpeg", ok: ff.ok },
            { name: "Email provider", ok: cm.emailProviderConfigured() },
        ];
        await cm.audit({ actorId: req.user.id, category: "advanced", action: "diagnostics", summary: "Diagnostics run" });
        return d;
    }),
);
router.get(
    "/export",
    wrap(async (req, res) => {
        const out = {};
        for (const d of REGISTRY) {
            if (d.secret || d.policy === "env-only" || d.policy === "reserved") continue; // credentials are never exported
            const x = cm.describe(d.key);
            if (x.configured && x.source !== "env") out[d.key] = x.value;
        }
        await cm.audit({ actorId: req.user.id, category: "advanced", action: "export", summary: "Non-secret settings exported" });
        res.set("Content-Disposition", 'attachment; filename="flux-settings.json"');
        return { format: "flux-settings", version: 1, exportedAt: new Date().toISOString(), settings: out };
    }),
);
router.post(
    "/import",
    heavy,
    requirePin,
    wrap(async (req) => {
        const s = clean(req.body).settings;
        if (!s || typeof s !== "object" || Array.isArray(s)) throw new ConfigError("Not a FLUX settings file.", { status: 400 });
        const changes = {};
        const skipped = [];
        for (const [k, v] of Object.entries(s)) {
            const d = BY_KEY.get(k);
            if (!d || d.secret || d.policy === "env-only" || d.policy === "reserved") {
                skipped.push(k);
                continue;
            }
            changes[k] = String(v);
        }
        const r = await cm.setMany(changes, { actorId: req.user.id, category: "advanced" });
        return { ...r, skipped };
    }),
);

// restart-sensitive services re-init through hooks registered once
cm.onChange(["HWACCEL", "TRANSCODE_PREFERENCE"], () => {
    try {
        require("../../utils/streaming/hwAccel").invalidate();
        require("../../utils/streaming/transcoderService").resetHWBroken();
        hwProbeCache = null;
    } catch {
        /* services not loaded */
    }
});

module.exports = router;
