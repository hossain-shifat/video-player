"use strict";

/**
 * config/configManager.js — FLUX's single configuration authority.
 *
 *   • Resolves every setting from exactly one place with ONE precedence rule (see resolveOne).
 *   • Encrypts secrets (AES-256-GCM, key kept OUTSIDE the database) and stores them in Prisma.
 *   • Writes the effective values into process.env so every existing service keeps reading the names it
 *     always read — nothing else implements its own precedence. Services that cache at load are marked
 *     apply:"restart" in configRegistry.js; the rest pick changes up live (some via onChange hooks).
 *   • Migrates env values into the store (idempotent, verified, never touches .env), guards sensitive
 *     changes with an Argon2id Configuration PIN, tracks restart-required changes, writes the audit trail.
 *
 * Boot order (server.js): dotenv → await configManager.init() → require everything else.
 *
 * PRECEDENCE (per key)
 *   env-only / reserved   env value (or nothing) — the dashboard never writes it.
 *   env-first             env value always wins; a dashboard value is used only while the env var is absent.
 *   migratable            a stored row wins ONLY if it was migrated from the env value that is still in the env
 *                         (fingerprint match) or the env var is absent. If the env var is present and was never
 *                         migrated — or was edited after migration — the env value wins ("Managed by Environment").
 *   no row, no env        registry default (services apply their own defaults).
 */

const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { REGISTRY, BY_KEY, GROUPS, isEditable, isPlaceholder, probeWritableDir } = require("./configRegistry");

const SERVER_DIR = path.resolve(__dirname, "..");
const ENV0 = Object.freeze({ ...process.env }); // what the operator actually provided (.env / Docker) — never mutated
const MASK = "••••••••••••••••";
const PIN_MAX_FAILS = 5;
const PIN_LOCK_MS = 15 * 60 * 1000;
const UNLOCK_TTL_MS = 5 * 60 * 1000;
const ENC_AAD = "flux-config:v1:";

let prisma = null;
const S = {
    ready: false,
    degraded: null, // string when the DB schema is missing → env-only mode
    rows: new Map(),
    values: new Map(), // key → { value, source, ... } (plaintext, memory only)
    boot: new Map(),
    install: null,
    keyring: null,
    masterStatus: "unknown", // ok | created | missing | invalid | env
    hooks: [],
    startedAt: Date.now(),
};

// ─── tiny helpers ────────────────────────────────────────────────────────────
const b64 = (b) => Buffer.from(b).toString("base64");
const unb64 = (s) => Buffer.from(String(s), "base64");
const envVal = (key) => {
    const v = ENV0[key];
    return v === undefined || String(v).trim() === "" ? undefined : String(v).trim();
};
let _lock = Promise.resolve();
function withLock(fn) {
    const run = _lock.then(fn, fn);
    _lock = run.catch(() => {});
    return run;
}
class ConfigError extends Error {
    constructor(message, { status = 400, code = "CONFIG_ERROR", fields } = {}) {
        super(message);
        this.status = status;
        this.code = code;
        this.fields = fields;
    }
}

// ─── master key (never stored in the database) ───────────────────────────────
function keyFilePath() {
    const p = process.env.FLUX_MASTER_KEY_FILE || ENV0.FLUX_MASTER_KEY_FILE;
    return p ? path.resolve(p) : path.join(SERVER_DIR, "secrets", "config-master.key");
}
function newKeyring() {
    return { v: 1, current: "k1", keys: { k1: b64(crypto.randomBytes(32)) }, fp: b64(crypto.randomBytes(32)), createdAt: new Date().toISOString() };
}
function validKeyring(k) {
    return k && k.v === 1 && k.current && k.keys && k.keys[k.current] && unb64(k.keys[k.current]).length === 32 && k.fp && unb64(k.fp).length === 32;
}
function writeKeyring(k, { exclusive = false } = {}) {
    const file = keyFilePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + ".tmp-" + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(k, null, 2), { mode: 0o600 });
    if (exclusive && fs.existsSync(file)) {
        fs.rmSync(tmp, { force: true });
        throw new Error("master key file already exists");
    }
    fs.renameSync(tmp, file);
    try {
        fs.chmodSync(file, 0o600);
    } catch {
        /* Windows */
    }
}
function loadKeyring({ encryptedRowsExist }) {
    const envKey = ENV0.FLUX_MASTER_KEY;
    if (envKey) {
        let raw;
        try {
            raw = /^[0-9a-fA-F]{64}$/.test(envKey.trim()) ? Buffer.from(envKey.trim(), "hex") : unb64(envKey.trim());
        } catch {
            raw = Buffer.alloc(0);
        }
        if (raw.length !== 32) {
            S.masterStatus = "invalid";
            return null;
        }
        S.masterStatus = "env";
        const fp = crypto.createHmac("sha256", raw).update("flux-fp-key").digest();
        return { v: 1, current: "env", keys: { env: b64(raw) }, fp: b64(fp), fromEnv: true };
    }
    const file = keyFilePath();
    if (fs.existsSync(file)) {
        try {
            const k = JSON.parse(fs.readFileSync(file, "utf8"));
            if (validKeyring(k)) {
                S.masterStatus = "ok";
                return k;
            }
        } catch {
            /* fall through */
        }
        S.masterStatus = "invalid";
        return null;
    }
    if (encryptedRowsExist) {
        // Encrypted data exists but its key is gone: NEVER invent a new key (it would orphan every secret).
        S.masterStatus = "missing";
        return null;
    }
    const k = newKeyring();
    writeKeyring(k, { exclusive: true });
    S.masterStatus = "created";
    return k;
}
const curKey = () => unb64(S.keyring.keys[S.keyring.current]);
const fpKey = () => unb64(S.keyring.fp);
const fingerprint = (key, value) => crypto.createHmac("sha256", fpKey()).update(`env|${key}|${value}`).digest("hex").slice(0, 32);

function encrypt(key, plaintext) {
    if (!S.keyring) throw new ConfigError("The encryption key is unavailable, so secrets cannot be saved.", { status: 503, code: "MASTER_KEY_UNAVAILABLE" });
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv("aes-256-gcm", curKey(), iv);
    c.setAAD(Buffer.from(ENC_AAD + key));
    const ct = Buffer.concat([c.update(String(plaintext), "utf8"), c.final()]);
    return { valueEnc: b64(ct), iv: b64(iv), tag: b64(c.getAuthTag()), encVersion: 1, keyId: S.keyring.current };
}
function decrypt(row) {
    if (!S.keyring) throw new Error("master key unavailable");
    const k = S.keyring.keys[row.keyId || S.keyring.current];
    if (!k) throw new Error("unknown key id");
    const d = crypto.createDecipheriv("aes-256-gcm", unb64(k), unb64(row.iv));
    d.setAAD(Buffer.from(ENC_AAD + row.key));
    d.setAuthTag(unb64(row.tag));
    return Buffer.concat([d.update(unb64(row.valueEnc)), d.final()]).toString("utf8");
}

// ─── resolution ──────────────────────────────────────────────────────────────
function resolveOne(def) {
    const key = def.key;
    const e = envVal(key);
    const envPlaceholder = e !== undefined && isPlaceholder(e);
    const envUsable = e !== undefined && !envPlaceholder;
    const row = S.rows.get(key);
    const stored = S.values.has("row:" + key) ? S.values.get("row:" + key) : undefined; // decrypted row value

    const out = { key, value: undefined, source: "none", envPresent: e !== undefined, envPlaceholder, envChanged: false, rowStatus: row ? "ok" : "none" };

    const useEnv = () => {
        out.value = envUsable ? e : undefined;
        out.source = envUsable ? "env" : "none";
    };

    if (def.policy === "env-only" || def.policy === "reserved") {
        if (row && row.source === "generated" && stored !== undefined && !envUsable) {
            out.value = stored;
            out.source = "generated";
        } else useEnv();
    } else if (def.policy === "env-first") {
        if (envUsable) useEnv();
        else if (stored !== undefined) {
            out.value = stored;
            out.source = row.source;
        } else useEnv();
    } else {
        // migratable
        if (row && stored === undefined) {
            out.rowStatus = "unreadable"; // wrong/missing key → fall back to env, never to garbage
            useEnv();
        } else if (row) {
            if (!envUsable) {
                out.value = stored;
                out.source = row.source;
            } else if (row.envFingerprint && S.keyring && fingerprint(key, e) === row.envFingerprint) {
                out.value = stored;
                out.source = row.source; // migrated from this very env value → the store is authoritative
            } else {
                useEnv();
                out.envChanged = !!row.envFingerprint; // env edited after migration
            }
        } else useEnv();
    }
    if (out.value === undefined && def.default !== undefined) out.defaulted = true;
    return out;
}

function recomputeAll() {
    for (const def of REGISTRY) S.values.set(def.key, resolveOne(def));
}

function applyEnv() {
    for (const def of REGISTRY) {
        const r = S.values.get(def.key);
        if (!r) continue;
        if (r.value !== undefined) process.env[def.key] = String(r.value);
        else if (ENV0[def.key] === undefined || r.envPlaceholder) {
            // not provided (or only a placeholder) → make sure services see "unset", not a stale/placeholder value
            if (!(def.key === "JWT_SECRET" && r.envPlaceholder)) delete process.env[def.key];
        }
    }
    delete process.env.FLUX_MASTER_KEY; // not needed after boot; keeps it away from child processes (ffmpeg)
}

async function loadRows() {
    const rows = await prisma.systemSetting.findMany();
    S.rows = new Map();
    for (const k of [...S.values.keys()]) if (k.startsWith("row:")) S.values.delete(k);
    for (const r of rows) {
        if (r.key.startsWith("_meta.")) continue;
        S.rows.set(r.key, r);
        try {
            const v = r.isSecret ? (r.valueEnc ? decrypt(r) : undefined) : r.valuePlain ?? undefined;
            if (v !== undefined) S.values.set("row:" + r.key, v);
        } catch (e) {
            console.error(`[Config] could not decrypt "${r.key}" (${e.message}) — falling back to the environment value`);
        }
    }
}

async function reload() {
    await loadRows();
    recomputeAll();
    applyEnv();
}

// ─── public read API ─────────────────────────────────────────────────────────
function get(key, fallback) {
    const r = S.values.get(key);
    return r && r.value !== undefined ? r.value : fallback;
}
const getInt = (key, fb) => {
    const n = parseInt(get(key), 10);
    return Number.isFinite(n) ? n : fb;
};
const getBool = (key, fb = false) => {
    const v = get(key);
    if (v === undefined) return fb;
    return !["false", "0", "no", "off"].includes(String(v).toLowerCase());
};
const isSet = (key) => get(key) !== undefined;

const SOURCE_LABEL = { env: "Managed by Environment", dashboard: "Dashboard-managed", migrated: "Dashboard-managed", generated: "Generated by FLUX", none: "Not configured", default: "Default value" };

function describe(key) {
    const def = BY_KEY.get(key);
    if (!def) return null;
    const r = S.values.get(key) || resolveOne(def);
    const configured = r.value !== undefined && r.value !== "";
    const editableByPolicy = isEditable(def);
    const locked = !editableByPolicy || (r.source === "env" && r.envPresent) || (def.policy === "env-first" && r.envPresent && !r.envPlaceholder);
    let source = r.source;
    if (source === "none" && def.default !== undefined) source = "default";
    let note = "";
    if (def.policy === "reserved") note = "Documented in .env-stracture; not used by this version.";
    else if (def.policy === "env-only") note = "Change in .env or Docker.";
    else if (r.source === "env") note = r.envChanged ? "Environment value changed after migration — it takes precedence." : def.policy === "env-first" ? "Startup setting — change in .env or Docker." : "Change in .env, Docker, or migrate it to the dashboard.";
    else if (source === "dashboard" || source === "migrated") note = def.secret ? "Encrypted in the database." : "Stored in the database.";
    else if (source === "default") note = "Application default.";
    else if (r.envPlaceholder) note = "The environment value is a placeholder.";
    else note = "Not configured.";
    return {
        key,
        label: def.label,
        category: def.category,
        group: def.group,
        kind: def.kind,
        secret: !!def.secret,
        apply: def.apply,
        policy: def.policy,
        editable: editableByPolicy && !locked,
        locked,
        source,
        sourceLabel: SOURCE_LABEL[source] || source,
        configured,
        value: def.secret ? undefined : configured ? r.value : r.defaulted ? def.default : "",
        masked: def.secret && configured ? MASK : undefined,
        envPresent: r.envPresent,
        envPlaceholder: !!r.envPlaceholder,
        envChanged: !!r.envChanged,
        default: def.secret ? undefined : def.default,
        restartPending: restartPendingKeys().includes(key),
        note,
    };
}
// DATABASE_URL looks like a secret (it can embed credentials) → display only its status, never its value.
function describePublic(key) {
    const d = describe(key);
    if (!d) return null;
    if (key === "DATABASE_URL") {
        d.value = undefined;
        d.masked = d.configured ? "file:••••" : undefined;
    }
    return d;
}
const listByCategory = (category) => REGISTRY.filter((d) => d.category === category).map((d) => describePublic(d.key));
const listAll = () => REGISTRY.map((d) => describePublic(d.key));

// ─── restart tracking ────────────────────────────────────────────────────────
function snapshotBoot() {
    S.boot = new Map();
    for (const d of REGISTRY) S.boot.set(d.key, get(d.key) ?? null);
}
function restartPendingKeys() {
    const out = [];
    for (const d of REGISTRY) {
        if (d.apply !== "restart" && d.policy !== "env-first") continue;
        if (!S.boot.has(d.key)) continue;
        if ((get(d.key) ?? null) !== S.boot.get(d.key)) out.push(d.key);
    }
    return out;
}

// ─── install state ───────────────────────────────────────────────────────────
async function loadInstall() {
    S.install = await prisma.installState.findUnique({ where: { id: "singleton" } });
    fireInstalled();
    return S.install;
}
// Background jobs that call external services (TMDB, YouTube …) register here and start only once setup is complete —
// a brand-new, unconfigured server makes no outgoing requests of its own.
const _installedHooks = [];
function fireInstalled() {
    if (!S.install || S.install.status !== "complete") return;
    while (_installedHooks.length) {
        const fn = _installedHooks.shift();
        try {
            fn();
        } catch (e) {
            console.error("[Config] start-after-setup job failed:", e.message);
        }
    }
}
/** Run `fn` once the installation is complete — immediately if it already is. */
function whenInstalled(fn, label = "background job") {
    if (isInstalled()) return fn();
    console.log(`[Config] Setup is not finished yet — ${label} starts after it.`);
    _installedHooks.push(fn);
}
const envSetupComplete = () => {
    try {
        return require("./installService").envSatisfiesSetup(); // lazy: installService requires this module
    } catch {
        return false;
    }
};
const wizardForced = (st) => {
    try {
        return !!JSON.parse(st?.migrationJson || "{}").wizardForced;
    } catch {
        return false;
    }
};
async function ensureInstallState() {
    let st = await loadInstall();
    if (st) return st;
    const admins = await prisma.user.count({ where: { role: "admin" } });
    let version = null;
    try {
        version = JSON.parse(fs.readFileSync(path.join(SERVER_DIR, "package.json"), "utf8")).version;
    } catch {
        /* optional */
    }
    // First run: accounts already exist (older install) or the environment provides every credential → no wizard, straight to the login page.
    const envReady = admins === 0 && envSetupComplete();
    if (envReady) console.log("[Config] Credentials found in the environment — setup skipped. Open the site, sign in or register (register with ADMIN_EMAIL to become administrator).");
    try {
        st = await prisma.installState.create({
            data: admins > 0 || envReady ? { id: "singleton", status: "complete", legacy: true, completedAt: new Date(), appVersion: version } : { id: "singleton", status: "incomplete", appVersion: version },
        });
    } catch (e) {
        if (e.code !== "P2002") throw e; // a parallel boot created it first
        st = await loadInstall();
    }
    S.install = st;
    fireInstalled();
    return st;
}
/** A server that started WITHOUT credentials (wizard showing) and later got them in its environment: skip the wizard, unless it was opened on purpose. */
async function adoptEnvironmentSetup() {
    const st = S.install;
    if (!st || st.status === "complete" || st.adminUserId || wizardForced(st) || !envSetupComplete()) return false;
    S.install = await prisma.installState.update({ where: { id: "singleton" }, data: { status: "complete", legacy: true, completedAt: new Date() } });
    console.log("[Config] Credentials found in the environment — setup skipped. Open the site, sign in or register (register with ADMIN_EMAIL to become administrator).");
    fireInstalled();
    return true;
}
const isInstalled = () => !!S.install && S.install.status === "complete";
/**
 * Installation says "complete" but no administrator account exists (database restored/reset, admin removed): the login page would be
 * a dead end — nobody could ever sign in to manage FLUX. Re-open the wizard instead (it creates the administrator; every stored
 * setting is kept). Ordinary restarts never reach this: with at least one administrator present nothing changes. Cheap: one read + one
 * count, at most every 10 s.
 */
let _adminSeenAt = 0;
async function reconcileInstall() {
    if (!S.ready || !isInstalled()) return false;
    if (Date.now() - _adminSeenAt < 10000) return false;
    await loadInstall(); // also picks up `configAdmin.js reset-setup` run from another console, without restarting the server
    if (!isInstalled() || S.install.legacy) return !isInstalled(); // environment-managed / pre-existing installs are never re-opened
    const admins = await prisma.user.count({ where: { role: "admin", deletedAt: null } });
    if (admins > 0) {
        _adminSeenAt = Date.now();
        return false;
    }
    S.install = await prisma.installState.update({ where: { id: "singleton" }, data: { status: "incomplete", completedAt: null, adminUserId: null, migrationJson: JSON.stringify({ ...safeJson(S.install?.migrationJson), wizardForced: true }) } });
    console.warn("[Config] Setup was marked complete but no administrator account exists — the setup wizard is open again so one can be created. Your settings are kept.");
    return true;
}
const getInstall = () => S.install;

// ─── audit ───────────────────────────────────────────────────────────────────
async function audit({ actorId = null, category = "security", action, result = "success", summary = "", key = null }) {
    if (!prisma) return;
    try {
        await prisma.auditEvent.create({
            data: { action: "config." + action, actorId, targetLabel: category, detailJson: JSON.stringify({ category, summary: String(summary).slice(0, 200), result, key }) },
        });
    } catch (e) {
        console.error("[Config] audit write failed:", e.message);
    }
}

const nice = (key) => (BY_KEY.get(key) ? BY_KEY.get(key).label : key);
function summarizeChange(keys, verb) {
    const defs = keys.map((k) => BY_KEY.get(k)).filter(Boolean);
    if (!defs.length) return `Settings ${verb}`;
    const groups = [...new Set(defs.map((d) => d.group).filter(Boolean))];
    if (groups.length === 1 && defs.length > 1) return `${GROUPS[groups[0]]?.label || groups[0]} configuration ${verb}`;
    if (defs.length === 1) return `${defs[0].label} ${verb}`;
    return `${defs.length} settings ${verb}`;
}

// ─── hooks (services that must re-initialise when config changes) ────────────
function onChange(keysOrGroup, fn) {
    const set = keysOrGroup === null ? null : new Set(typeof keysOrGroup === "string" && GROUPS[keysOrGroup] ? GROUPS[keysOrGroup].keys : [].concat(keysOrGroup));
    S.hooks.push({ set, fn });
}
function runHooks(changed) {
    for (const h of S.hooks) {
        if (h.set && !changed.some((k) => h.set.has(k))) continue;
        try {
            const r = h.fn(changed);
            if (r && typeof r.catch === "function") r.catch((e) => console.error("[Config] hook failed:", e.message));
        } catch (e) {
            console.error("[Config] hook failed:", e.message);
        }
    }
}

// ─── writes ──────────────────────────────────────────────────────────────────
function validateValue(def, raw) {
    const r = def.validate(raw);
    if (!r.ok) return r;
    if (def.key === "HLS_TEMP_DIR") {
        const e = probeWritableDir(r.value);
        if (e) return { ok: false, error: e };
    }
    return r;
}

/**
 * Apply a batch atomically. changes: { KEY: "value" | null }  (null/undefined-in-object = remove).
 * Secrets: an empty string means "keep" and is skipped (blank preserves, removal is explicit via remove()).
 */
function setMany(changes, { actorId = null, category = "general", migrateFp = false } = {}) {
    return withLock(async () => {
        assertReady();
        const errors = {};
        const todo = [];
        for (const [key, raw] of Object.entries(changes || {})) {
            const def = BY_KEY.get(key);
            if (!def) {
                errors[key] = "Unknown setting";
                continue;
            }
            if (def.secret && (raw === "" || raw === undefined)) continue; // blank keeps the stored credential
            const d = describe(key);
            if (!isEditable(def)) {
                errors[key] = "This setting is managed outside the dashboard";
                continue;
            }
            if (d.locked && !migrateFp) {
                errors[key] = d.envChanged ? "Managed by Environment (changed after migration)" : "Managed by Environment — change it in .env or Docker";
                continue;
            }
            if (raw === null) {
                todo.push({ key, remove: true });
                continue;
            }
            const v = validateValue(def, raw);
            if (!v.ok) {
                errors[key] = v.error;
                continue;
            }
            if (!def.secret && String(get(key) ?? "") === String(v.value) && S.rows.has(key)) continue; // unchanged
            todo.push({ key, value: v.value, def });
        }
        const cross = crossValidate(todo);
        Object.assign(errors, cross);
        if (Object.keys(errors).length) {
            await audit({ actorId, category, action: "change_rejected", result: "failed", summary: "Validation failed: " + Object.keys(errors).map(nice).join(", ") });
            throw new ConfigError("Some settings are not valid.", { status: 422, code: "VALIDATION", fields: errors });
        }
        if (!todo.length) return { changed: [], version: S.install?.configVersion ?? 0, restartRequired: restartPendingKeys() };
        const prepared = todo.map((t) => {
            if (t.remove) return t;
            const prev = S.rows.get(t.key);
            // an edited migrated row keeps its fingerprint → the store stays authoritative while the env value is unchanged
            const base = { key: t.key, category: t.def.category, isSecret: t.def.secret, source: prev?.envFingerprint ? "migrated" : "dashboard", updatedById: actorId, envFingerprint: prev?.envFingerprint || null };
            if (t.def.secret) Object.assign(base, encrypt(t.key, t.value), { valuePlain: null });
            else Object.assign(base, { valuePlain: t.value, valueEnc: null, iv: null, tag: null });
            return { ...t, row: base };
        });
        await prisma.$transaction(async (tx) => {
            for (const t of prepared) {
                if (t.remove) await tx.systemSetting.deleteMany({ where: { key: t.key } });
                else await tx.systemSetting.upsert({ where: { key: t.key }, create: t.row, update: t.row });
            }
            await tx.installState.update({ where: { id: "singleton" }, data: { configVersion: { increment: 1 } } });
        });
        await loadInstall();
        await reload();
        const keys = prepared.map((t) => t.key);
        await audit({ actorId, category, action: "update", summary: summarizeChange(keys, prepared.every((t) => t.remove) ? "removed" : "updated"), key: keys.length === 1 ? keys[0] : null });
        runHooks(keys);
        return { changed: keys, version: S.install.configVersion, restartRequired: restartPendingKeys() };
    });
}

// Rules that involve more than one key.
function crossValidate(todo) {
    const errs = {};
    const next = (k) => {
        const t = todo.find((x) => x.key === k);
        if (t) return t.remove ? undefined : t.value;
        return get(k);
    };
    const flag = (k, fb = true) => {
        const v = next(k);
        return v === undefined ? fb : !["false", "0", "no", "off"].includes(String(v).toLowerCase());
    };
    const touched = (k) => todo.some((x) => x.key === k);
    if (touched("AUTH_PASSWORD_LOGIN_ENABLED") || touched("AUTH_GOOGLE_LOGIN_ENABLED")) {
        const googleOk = flag("AUTH_GOOGLE_LOGIN_ENABLED") && !!next("GOOGLE_CLIENT_ID") && !!next("GOOGLE_CLIENT_SECRET");
        if (!flag("AUTH_PASSWORD_LOGIN_ENABLED") && !googleOk) errs.AUTH_PASSWORD_LOGIN_ENABLED = "At least one sign-in method must stay on (Google needs working credentials)";
    }
    if (touched("AUTH_GOOGLE_LOGIN_ENABLED") && flag("AUTH_GOOGLE_LOGIN_ENABLED") && !(next("GOOGLE_CLIENT_ID") && next("GOOGLE_CLIENT_SECRET"))) errs.AUTH_GOOGLE_LOGIN_ENABLED = "Google login needs Google OAuth credentials first";
    if (touched("EMAIL_VERIFICATION_ENABLED") || touched("AUTH_EMAIL_VERIFICATION_REQUIRED")) {
        for (const k of ["EMAIL_VERIFICATION_ENABLED", "AUTH_EMAIL_VERIFICATION_REQUIRED"]) {
            if (touched(k) && flag(k) && !emailProviderConfigured(next)) errs[k] = "Needs a working email provider";
        }
    }
    if (touched("EMAIL_PASSWORD_RECOVERY_ENABLED") && flag("EMAIL_PASSWORD_RECOVERY_ENABLED") && !emailProviderConfigured(next)) errs.EMAIL_PASSWORD_RECOVERY_ENABLED = "Needs a working email provider";
    if (touched("SMTP_HOST") && next("SMTP_HOST") && !next("SMTP_FROM") && !next("SMTP_USER")) errs.SMTP_FROM = "Enter a sender email";
    if (touched("GOOGLE_CLIENT_ID") !== touched("GOOGLE_CLIENT_SECRET") && false) errs.GOOGLE_CLIENT_SECRET = "Provide both";
    return errs;
}
function emailProviderConfigured(next = get) {
    const prov = next("EMAIL_PROVIDER");
    const smtp = !!next("SMTP_HOST");
    const resend = !!next("RESEND_API_KEY");
    if (prov === "smtp") return smtp;
    if (prov === "resend") return resend;
    return smtp || resend;
}

function remove(keys, { actorId = null, category = "general" } = {}) {
    const obj = {};
    for (const k of [].concat(keys)) obj[k] = null;
    return setMany(obj, { actorId, category });
}
function removeGroup(group, { actorId = null } = {}) {
    const g = GROUPS[group];
    if (!g) throw new ConfigError("Unknown integration", { status: 404 });
    const present = g.keys.filter((k) => S.rows.has(k) && isEditable(BY_KEY.get(k)));
    if (!present.length) throw new ConfigError("Nothing dashboard-managed to remove. Environment-managed values must be removed in .env or Docker.", { status: 409, code: "NOTHING_TO_REMOVE" });
    return remove(present, { actorId, category: BY_KEY.get(g.keys[0]).category });
}

// ─── migration (env → encrypted store) ───────────────────────────────────────
async function migrateEnv({ actorId = null, only = null } = {}) {
    return withLock(async () => {
        assertReady();
        const report = [];
        const status = (def, s, message) => report.push({ key: def.key, label: def.label, secret: !!def.secret, status: s, message: message || "" });
        let migratedAny = false;
        for (const def of REGISTRY) {
            if (only && !only.includes(def.key)) continue;
            const e = envVal(def.key);
            if (e === undefined) {
                if (def.policy === "migratable" || def.policy === "env-first") status(def, "missing");
                continue;
            }
            if (def.policy === "reserved") {
                status(def, "env-managed", "Experimental / not used by this version");
                continue;
            }
            if (def.policy === "env-only" || def.policy === "env-first") {
                status(def, "env-managed", def.policy === "env-only" ? "Bootstrap setting — stays in the environment" : "Startup setting — stays in the environment");
                continue;
            }
            if (isPlaceholder(e)) {
                status(def, "invalid", "The value is a placeholder");
                continue;
            }
            const v = def.validate(e);
            if (!v.ok) {
                status(def, "invalid", v.error);
                continue;
            }
            const row = S.rows.get(def.key);
            const fp = S.keyring ? fingerprint(def.key, e) : null;
            if (row && row.envFingerprint === fp) {
                status(def, "already-configured");
                continue;
            }
            if (!S.keyring) {
                status(def, "failed", "Encryption key unavailable");
                continue;
            }
            try {
                if (row && !row.envFingerprint && S.values.has("row:" + def.key)) {
                    // A dashboard value already exists: keep it, just hand authority to the store.
                    await prisma.systemSetting.update({ where: { key: def.key }, data: { envFingerprint: fp } });
                    status(def, "already-configured", "Dashboard value kept");
                    migratedAny = true;
                    continue;
                }
                const data = { key: def.key, category: def.category, isSecret: def.secret, source: "migrated", envFingerprint: fp, updatedById: actorId };
                if (def.secret) Object.assign(data, encrypt(def.key, v.value), { valuePlain: null });
                else Object.assign(data, { valuePlain: v.value, valueEnc: null, iv: null, tag: null });
                await prisma.systemSetting.upsert({ where: { key: def.key }, create: data, update: data });
                // verify the backend can read it back before anything depends on it
                const back = await prisma.systemSetting.findUnique({ where: { key: def.key } });
                const plain = back.isSecret ? decrypt(back) : back.valuePlain;
                if (plain !== v.value) throw new Error("read-back mismatch");
                status(def, "migrated");
                migratedAny = true;
            } catch (err) {
                await prisma.systemSetting.deleteMany({ where: { key: def.key, source: "migrated" } }).catch(() => {}); // env stays effective
                status(def, "failed", "Could not verify the stored copy; the environment value stays in use");
            }
        }
        const stamp = {};
        for (const r of report) stamp[r.key] = { status: r.status, at: new Date().toISOString() };
        const cur = safeJson(S.install?.migrationJson, {});
        await prisma.installState.update({ where: { id: "singleton" }, data: { migrationJson: JSON.stringify({ ...cur, ...stamp }), ...(migratedAny ? { configVersion: { increment: 1 } } : {}) } });
        await loadInstall();
        await reload();
        for (const r of report) {
            const d = BY_KEY.get(r.key);
            if ((r.status === "migrated" || r.status === "already-configured") && d.apply === "restart" && restartPendingKeys().includes(r.key)) r.status = "restart-required";
        }
        const moved = report.filter((r) => r.status === "migrated").length;
        await audit({ actorId, category: "advanced", action: "migrate_env", result: report.some((r) => r.status === "failed") ? "failed" : "success", summary: `Environment migration: ${moved} migrated, ${report.filter((r) => r.status === "failed").length} failed` });
        if (moved) runHooks(report.filter((r) => r.status === "migrated").map((r) => r.key));
        return report;
    });
}
function envStatus() {
    const mig = safeJson(S.install?.migrationJson, {});
    return REGISTRY.filter((d) => d.policy !== "reserved" || envVal(d.key) !== undefined).map((d) => {
        const dsc = describePublic(d.key);
        const e = envVal(d.key);
        let status = "missing";
        if (e !== undefined) status = isPlaceholder(e) ? "invalid" : "detected";
        if (dsc.source === "env" && e !== undefined && !isPlaceholder(e)) status = "env-managed";
        if (dsc.source === "migrated" || (S.rows.get(d.key)?.envFingerprint && dsc.source === "dashboard")) status = "migrated";
        if (mig[d.key]?.status === "failed" && status !== "migrated") status = "failed";
        if (dsc.restartPending) status = "restart-required";
        return { key: d.key, label: d.label, secret: !!d.secret, status, source: dsc.source, sourceLabel: dsc.sourceLabel, envPresent: e !== undefined };
    });
}
const safeJson = (s, fb) => {
    try {
        return JSON.parse(s || "");
    } catch {
        return fb;
    }
};

// ─── Configuration PIN (Argon2id) + short-lived unlock ───────────────────────
const argon2 = () => require("argon2");
const PIN_OPTS = () => ({ type: argon2().argon2id, memoryCost: 2 ** 16, timeCost: 3, parallelism: 1 });
function validatePinFormat(pin) {
    const s = String(pin ?? "");
    if (!/^\d{6}$/.test(s)) return "The PIN must be exactly 6 digits";
    if (/^(\d)\1{5}$/.test(s) || "0123456789".includes(s) || "9876543210".includes(s)) return "Choose a PIN that is not a repeated or sequential number";
    return null;
}
const hasPin = () => !!S.install?.pinHash;
async function setPin(pin, { actorId = null, initial = false } = {}) {
    const err = validatePinFormat(pin);
    if (err) throw new ConfigError(err, { status: 422, code: "PIN_FORMAT" });
    const hash = await argon2().hash(String(pin), PIN_OPTS());
    await prisma.installState.update({ where: { id: "singleton" }, data: { pinHash: hash, pinSetAt: new Date(), pinFailCount: 0, pinLockedUntil: null, configVersion: { increment: 1 } } });
    await loadInstall();
    await audit({ actorId, category: "security", action: initial ? "pin_set" : "pin_changed", summary: initial ? "Configuration PIN set" : "Configuration PIN changed" });
}
async function verifyPin(pin, { actorId = null } = {}) {
    return withLock(async () => {
        await loadInstall();
        const st = S.install;
        if (!st?.pinHash) return { ok: false, code: "PIN_NOT_SET" };
        if (st.pinLockedUntil && st.pinLockedUntil > new Date()) {
            return { ok: false, code: "PIN_LOCKED", retryAfterSec: Math.ceil((st.pinLockedUntil - Date.now()) / 1000) };
        }
        let ok = false;
        try {
            ok = /^\d{6}$/.test(String(pin ?? "")) && (await argon2().verify(st.pinHash, String(pin)));
        } catch {
            ok = false;
        }
        if (ok) {
            if (st.pinFailCount || st.pinLockedUntil) await prisma.installState.update({ where: { id: "singleton" }, data: { pinFailCount: 0, pinLockedUntil: null } });
            return { ok: true };
        }
        const fails = st.pinFailCount + 1;
        const lock = fails >= PIN_MAX_FAILS;
        await prisma.installState.update({ where: { id: "singleton" }, data: { pinFailCount: lock ? 0 : fails, pinLockedUntil: lock ? new Date(Date.now() + PIN_LOCK_MS) : null } });
        await loadInstall();
        await audit({ actorId, category: "security", action: "pin_failed", result: "failed", summary: lock ? "Configuration PIN locked after repeated failures" : "Wrong Configuration PIN" });
        return lock ? { ok: false, code: "PIN_LOCKED", retryAfterSec: Math.ceil(PIN_LOCK_MS / 1000) } : { ok: false, code: "PIN_INVALID", attemptsLeft: PIN_MAX_FAILS - fails };
    });
}
async function changePin(oldPin, newPin, { actorId = null } = {}) {
    const v = await verifyPin(oldPin, { actorId });
    if (!v.ok) return v;
    await setPin(newPin, { actorId });
    return { ok: true };
}
function makeUnlockToken(userId, sessionId) {
    const exp = Date.now() + UNLOCK_TTL_MS;
    const stamp = S.install?.pinSetAt ? new Date(S.install.pinSetAt).getTime() : 0;
    const payload = `${userId}.${sessionId || "-"}.${exp}.${stamp}`;
    const sig = crypto.createHmac("sha256", fpKey()).update("unlock|" + payload).digest("base64url");
    return { token: `${b64(payload)}.${sig}`, expiresAt: exp };
}
function checkUnlockToken(token, userId, sessionId) {
    try {
        if (!S.keyring || !token) return false;
        const [p, sig] = String(token).split(".");
        const payload = unb64(p).toString("utf8");
        const want = crypto.createHmac("sha256", fpKey()).update("unlock|" + payload).digest("base64url");
        const a = Buffer.from(sig || "");
        const b = Buffer.from(want);
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
        const [uid, sid, exp, stamp] = payload.split(".");
        if (uid !== userId || sid !== (sessionId || "-") || Number(exp) < Date.now()) return false;
        const cur = S.install?.pinSetAt ? new Date(S.install.pinSetAt).getTime() : 0;
        return Number(stamp) === cur;
    } catch {
        return false;
    }
}

// ─── persisted test results ──────────────────────────────────────────────────
async function saveTestResult(target, result) {
    if (!prisma) return;
    const rec = { ok: !!result.ok, at: new Date().toISOString(), message: String(result.message || "").slice(0, 300), detail: result.detail || null };
    const prev = await getTestResult(target);
    if (rec.ok) rec.lastOkAt = rec.at;
    else if (prev?.lastOkAt) rec.lastOkAt = prev.lastOkAt;
    await prisma.systemSetting
        .upsert({ where: { key: "_meta.test." + target }, create: { key: "_meta.test." + target, category: "meta", valuePlain: JSON.stringify(rec) }, update: { valuePlain: JSON.stringify(rec) } })
        .catch(() => {});
}
async function getTestResult(target) {
    if (!prisma) return null;
    const r = await prisma.systemSetting.findUnique({ where: { key: "_meta.test." + target } }).catch(() => null);
    return r ? safeJson(r.valuePlain, null) : null;
}
async function clearTestResult(target) {
    await prisma?.systemSetting.deleteMany({ where: { key: "_meta.test." + target } }).catch(() => {});
}

// ─── integration summary ─────────────────────────────────────────────────────
function integrationStatus(group) {
    const g = GROUPS[group];
    const defs = g.keys.map((k) => describe(k));
    let configured;
    switch (group) {
        case "email":
            configured = emailProviderConfigured();
            break;
        case "google":
            configured = isSet("GOOGLE_CLIENT_ID") && isSet("GOOGLE_CLIENT_SECRET");
            break;
        case "tmdb":
            configured = isSet("TMDB_API_KEY") || isSet("TMDB_READ_ACCESS_TOKEN");
            break;
        case "firebase":
            configured = isSet("FIREBASE_SERVICE_ACCOUNT_JSON") || isSet("FIREBASE_SERVICE_ACCOUNT_PATH");
            break;
        default:
            configured = defs.some((d) => d.configured && d.secret);
    }
    const sources = [...new Set(defs.filter((d) => d.configured).map((d) => d.source))];
    return { group, label: g.label, counted: g.counted, configured, sources, managedByEnv: sources.includes("env"), restartPending: defs.some((d) => d.restartPending) };
}
const integrationSummary = () => {
    const list = Object.keys(GROUPS).map(integrationStatus);
    const counted = list.filter((i) => i.counted);
    return { configured: counted.filter((i) => i.configured).length, total: counted.length, list };
};

// ─── recovery / rotation (used by scripts/configAdmin.js) ────────────────────
async function rotateMasterKey({ actorId = null } = {}) {
    return withLock(async () => {
        assertReady();
        if (S.keyring.fromEnv) throw new ConfigError("The key is supplied through FLUX_MASTER_KEY; rotate it by re-running with a new value and the old one in FLUX_MASTER_KEY_PREVIOUS.", { status: 409 });
        const id = "k" + (Object.keys(S.keyring.keys).length + 1);
        const next = { ...S.keyring, keys: { ...S.keyring.keys, [id]: b64(crypto.randomBytes(32)) }, current: id };
        const backup = keyFilePath() + ".bak-" + Date.now();
        fs.copyFileSync(keyFilePath(), backup); // the old keyring is kept until you delete it
        writeKeyring(next);
        S.keyring = next;
        const rows = await prisma.systemSetting.findMany({ where: { isSecret: true } });
        await prisma.$transaction(async (tx) => {
            for (const r of rows) {
                if (!r.valueEnc) continue;
                const plain = decrypt({ ...r, key: r.key }); // decrypt with the keyId stored on the row (old key still in the ring)
                const enc = encrypt(r.key, plain);
                await tx.systemSetting.update({ where: { key: r.key }, data: enc });
            }
        });
        await reload();
        await audit({ actorId, category: "security", action: "key_rotated", summary: "Master key rotated" });
        return { keyId: id, reencrypted: rows.length, backup };
    });
}
async function resetPinFromServer() {
    assertReady();
    await prisma.installState.update({ where: { id: "singleton" }, data: { pinHash: null, pinSetAt: null, pinFailCount: 0, pinLockedUntil: null, configVersion: { increment: 1 } } });
    await loadInstall();
    await audit({ category: "security", action: "pin_reset_server", summary: "Configuration PIN reset from the server console" });
}

// ─── JWT secret bootstrap ────────────────────────────────────────────────────
// Fresh installs (no users yet → no sessions to invalidate) get a strong generated secret, stored encrypted,
// exactly once. Existing installs are NEVER given a new secret (it would log everybody out); the Security
// panel just reports the weakness.
async function ensureJwtSecret() {
    const e = envVal("JWT_SECRET");
    if (e && !isPlaceholder(e) && e.length >= 32) return;
    if (S.rows.has("JWT_SECRET") && S.values.has("row:JWT_SECRET")) return;
    if (!S.keyring) return;
    const users = await prisma.user.count();
    if (users > 0) return;
    const secret = crypto.randomBytes(48).toString("base64url");
    const data = { key: "JWT_SECRET", category: "security", isSecret: true, source: "generated", valuePlain: null, ...encrypt("JWT_SECRET", secret) };
    try {
        await prisma.systemSetting.create({ data });
        await reload();
        console.log("[Config] Generated a signing secret for this new installation (stored encrypted).");
    } catch (err) {
        if (err.code !== "P2002") throw err; // already created by a parallel boot — fine
    }
}

// ─── diagnostics ─────────────────────────────────────────────────────────────
function diagnostics() {
    const problems = [];
    if (S.degraded) problems.push({ level: "error", message: S.degraded });
    if (S.masterStatus === "missing") problems.push({ level: "error", message: "Encrypted settings exist but the master key file is missing. Restore it from backup." });
    if (S.masterStatus === "invalid") problems.push({ level: "error", message: "The master key is unreadable or malformed." });
    const jwt = describe("JWT_SECRET");
    if (!jwt.configured) problems.push({ level: "warn", message: "JWT_SECRET is not set — the built-in development secret is in use. Set a long random JWT_SECRET (this logs everyone out once)." });
    else if (envVal("JWT_SECRET") && (isPlaceholder(envVal("JWT_SECRET")) || envVal("JWT_SECRET").length < 32)) problems.push({ level: "warn", message: "JWT_SECRET is a placeholder or shorter than 32 characters." });
    for (const d of REGISTRY) {
        const e = envVal(d.key);
        if (e !== undefined && isPlaceholder(e) && d.policy !== "reserved" && d.key !== "JWT_SECRET") problems.push({ level: "warn", message: `${d.key} still has a placeholder value.` });
        if (e !== undefined && d.policy !== "env-only" && d.policy !== "reserved" && !isPlaceholder(e)) {
            const v = d.validate(e);
            if (!v.ok) problems.push({ level: "warn", message: `${d.key} in the environment is invalid: ${v.error}` });
        }
    }
    if (restartPendingKeys().length) problems.push({ level: "info", message: `${restartPendingKeys().length} setting(s) wait for a restart.` });
    return { passed: !problems.some((p) => p.level === "error"), problems, version: S.install?.configVersion ?? 0, lastUpdate: S.install?.updatedAt || null };
}

function assertReady() {
    if (!S.ready) throw new ConfigError(S.degraded || "The configuration store is not available.", { status: 503, code: "STORE_UNAVAILABLE" });
}

// ─── init ────────────────────────────────────────────────────────────────────
let _initPromise = null;
function init() {
    if (_initPromise) return _initPromise;
    _initPromise = (async () => {
        // env-only picture first, so a database problem never stops FLUX from booting.
        recomputeAll();
        snapshotBoot();
        try {
            if (process.env.FLUX_SKIP_PROVISION !== "1") {
                // Create folders/tables/client for a first run so nobody types database commands (config/provision.js).
                const prov = await require("./provision").ensure();
                if (prov.restartNeeded) {
                    S.restartNeeded = true;
                    throw new Error("RESTART_NEEDED");
                }
                if (!prov.ok) throw new Error("PROVISION_FAILED: " + prov.error);
            }
            const rawClient = require("../auth/prismaClient");
            if (process.env.FLUX_SKIP_PROVISION !== "1") {
                // The client may point at a different database file than provision.js prepared → check the one it really uses.
                const fix = await require("./provision").ensureAppTables(rawClient);
                if (!fix.ok) throw new Error("PROVISION_FAILED: " + fix.error);
            }
            prisma = require("./configDb").wrap(rawClient);
            if (!prisma.systemSetting || !prisma.installState) throw new Error("PRISMA_CLIENT_STALE");
            const enc = await prisma.systemSetting.count({ where: { isSecret: true, valueEnc: { not: null } } });
            S.keyring = loadKeyring({ encryptedRowsExist: enc > 0 });
            await ensureInstallState();
            await adoptEnvironmentSetup();
            await reconcileInstall();
            await loadRows();
            recomputeAll();
            S.ready = true;
            await ensureJwtSecret();
            applyEnv();
            if (S.masterStatus === "created") console.log(`[Config] Created a new master key at ${keyFilePath()} — back this file up; without it stored credentials cannot be decrypted.`);
        } catch (err) {
            S.ready = false;
            if (err.message === "RESTART_NEEDED") S.degraded = "FLUX prepared its database client and needs to restart once.";
            else if (err.message.startsWith("PROVISION_FAILED: ")) S.degraded = err.message.slice(18);
            else if (err.message === "PRISMA_CLIENT_STALE" || /no such table|does not exist/i.test(err.message)) S.degraded = "The database is not ready. In server/ run:  npx prisma db push  &&  npx prisma generate  — then restart.";
            else S.degraded = `Configuration store unavailable: ${err.message}`;
            console.error("[Config] " + S.degraded);
            recomputeAll();
            applyEnv();
        }
        snapshotBoot();
        return S.ready;
    })();
    return _initPromise;
}

const status = () => ({ ready: S.ready, degraded: S.degraded, masterKey: S.masterStatus, installed: isInstalled(), legacy: !!S.install?.legacy, restartNeeded: !!S.restartNeeded });

module.exports = {
    init,
    get,
    getInt,
    getBool,
    isSet,
    describe: describePublic,
    listByCategory,
    listAll,
    setMany,
    remove,
    removeGroup,
    migrateEnv,
    envStatus,
    onChange,
    reload: () => withLock(reload),
    restartPendingKeys,
    status,
    diagnostics,
    integrationStatus,
    integrationSummary,
    emailProviderConfigured,
    // install / pin / audit / tests
    ensureInstallState,
    loadInstall,
    isInstalled,
    getInstall,
    reconcileInstall,
    whenInstalled,
    adoptEnvironmentSetup,
    hasPin,
    setPin,
    verifyPin,
    changePin,
    validatePinFormat,
    makeUnlockToken,
    checkUnlockToken,
    audit,
    saveTestResult,
    getTestResult,
    clearTestResult,
    rotateMasterKey,
    resetPinFromServer,
    // internals the install service / routes need
    _: { S, withLock, encrypt, decrypt, fingerprint, envVal, ENV0, ConfigError, getPrisma: () => prisma, assertReady, keyFilePath, validateValue, safeJson, MASK, PIN_MAX_FAILS },
    ConfigError,
};
