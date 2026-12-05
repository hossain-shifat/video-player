"use strict";

/**
 * config/installService.js — first-time installation.
 *
 * The wizard keeps everything in the browser until the last step ("Nothing is saved until the final
 * step"), then calls review() (live checks) and finish() (one atomic transaction). finish() is idempotent:
 * it refuses once installation is complete, serialises concurrent calls, and can be retried safely.
 */

const os = require("os");
const fs = require("fs");
const path = require("path");
const cm = require("./configManager");
const tests = require("./configTests");
const { GROUPS, validators, BY_KEY } = require("./configRegistry");

const { ConfigError, getPrisma, withLock, encrypt, envVal } = cm._;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

function detectedAddress() {
    for (const list of Object.values(os.networkInterfaces())) {
        for (const i of list || []) if (i.family === "IPv4" && !i.internal) return i.address;
    }
    return null;
}
const maskEmail = (e) => e.replace(/^(.)(.*)(@.*)$/, (m, a, b, c) => a + "•".repeat(Math.max(2, Math.min(6, b.length))) + c);

/**
 * First-run branch "the user already has credentials in the environment": TMDB, OMDb, Google sign-in, Firebase and ADMIN_EMAIL are all
 * provided by the server's environment (.env / Docker variables), so there is nothing left for the wizard to ask → the site goes straight
 * to the login page. Anything missing → the wizard (it skips whatever the environment already provides). Presence only — no network
 * calls at boot; Settings has the live tests.
 */
function envSatisfiesSetup() {
    const reg = require("./configRegistry");
    const has = (...keys) => keys.some((k) => { const v = envVal(k); return !!v && !reg.isPlaceholder(v); });
    return has("TMDB_API_KEY", "TMDB_READ_ACCESS_TOKEN") && has("OMDB_API_KEY") && has("GOOGLE_CLIENT_ID") && has("GOOGLE_CLIENT_SECRET") && has("FIREBASE_SERVICE_ACCOUNT_JSON", "FIREBASE_SERVICE_ACCOUNT_PATH") && has("ADMIN_EMAIL");
}

/** Everything the wizard may know before an administrator exists. No secrets, no values. */
function status() {
    const st = cm.status();
    const adminEnv = envVal("ADMIN_EMAIL");
    const envGroups = Object.keys(GROUPS).filter((g) => GROUPS[g].counted).filter((g) => GROUPS[g].keys.some((k) => envVal(k) && !require("./configRegistry").isPlaceholder(envVal(k))));
    // the service-account FILE (FIREBASE_SERVICE_ACCOUNT_PATH) counts as Firebase being provided by the environment, like the JSON variable
    const fbPath = envVal("FIREBASE_SERVICE_ACCOUNT_PATH");
    if (fbPath && !require("./configRegistry").isPlaceholder(fbPath) && !envGroups.includes("firebase")) envGroups.push("firebase");
    return {
        installed: st.installed,
        storeReady: st.ready,
        storeProblem: st.ready ? null : st.degraded,
        version: safeVersion(),
        adminEmailLocked: !!adminEnv,
        adminEmailHint: adminEnv ? maskEmail(adminEnv) : null,
        envDetected: envGroups, // group ids only (email / tmdb / omdb / google / firebase / subsource)
        detectedAddress: detectedAddress(),
        defaults: { serverName: cm.get("SERVER_NAME") || "FLUX", publicUrl: cm.get("SERVER_BASE_URL") || "", description: cm.get("SERVER_DESCRIPTION") || "" },
        resumable: false,
    };
}
function safeVersion() {
    try {
        return JSON.parse(fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8")).version;
    } catch {
        return "1.0.0";
    }
}

// ─── field validation (shared by review + finish) ────────────────────────────
function passwordProblem(pw) {
    if (typeof pw !== "string" || pw.length < 10) return "Use at least 10 characters";
    if (pw.length > 128) return "Use at most 128 characters";
    if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return "Mix letters and numbers";
    return null;
}
function normalise(p = {}) {
    const s = p.server || {};
    const a = p.admin || {};
    return {
        server: { name: String(s.name ?? "").trim() || "FLUX", publicUrl: String(s.publicUrl ?? "").trim(), description: String(s.description ?? "").trim() },
        admin: { name: String(a.name ?? "").trim(), email: String(a.email ?? "").trim().toLowerCase(), password: typeof a.password === "string" ? a.password : "" },
        pin: String(p.pin ?? ""),
        email: p.email && p.email.provider ? p.email : null,
        integrations: p.integrations || {},
    };
}
function validateServer(n) {
    const f = {};
    const name = BY_KEY.get("SERVER_NAME").validate(n.server.name || "FLUX");
    if (!name.ok) f.name = name.error; // the name is optional: blank means "FLUX"
    if (n.server.publicUrl) {
        const u = BY_KEY.get("SERVER_BASE_URL").validate(n.server.publicUrl);
        if (!u.ok) f.publicUrl = u.error;
    }
    if (n.server.description) {
        const d = BY_KEY.get("SERVER_DESCRIPTION").validate(n.server.description);
        if (!d.ok) f.description = d.error;
    }
    return f;
}
function validateAdmin(n) {
    const f = {};
    if (!n.admin.name || n.admin.name.length > 100) f.name = "Enter your name";
    if (!EMAIL_RE.test(n.admin.email)) f.email = "Enter a valid email address";
    else if (envVal("ADMIN_EMAIL") && envVal("ADMIN_EMAIL").toLowerCase() !== n.admin.email) f.email = "An administrator email is already set on this server — only that email can be used";
    const pw = passwordProblem(n.admin.password);
    if (pw) f.password = pw;
    return f;
}

// Translate the wizard's email form into config keys + a test candidate.
function emailKeys(e) {
    if (!e) return { keys: {}, candidate: null, label: null };
    const provider = String(e.provider).toLowerCase();
    if (provider === "resend") {
        return {
            keys: { EMAIL_PROVIDER: "resend", RESEND_API_KEY: e.apiKey, RESEND_FROM: e.from, RESEND_ACCOUNT_EMAIL: e.accountEmail || "", EMAIL_FROM_NAME: e.fromName || "" },
            candidate: { provider: "resend", resendKey: e.apiKey, from: e.from, fromName: e.fromName, resendAccountEmail: e.accountEmail },
            label: `Resend · ${e.from || ""}`,
        };
    }
    // "smtp" and the Gmail preset are both SMTP
    const gmail = provider === "gmail";
    const host = gmail ? "smtp.gmail.com" : e.host;
    const port = gmail ? String(e.port || 587) : String(e.port || 587);
    const security = e.security || (gmail ? (String(port) === "465" ? "ssl" : "starttls") : String(port) === "465" ? "ssl" : "starttls");
    return {
        keys: { EMAIL_PROVIDER: "smtp", SMTP_HOST: host, SMTP_PORT: port, SMTP_USER: e.user || "", SMTP_PASS: e.pass, SMTP_SECURITY: security, SMTP_FROM: e.from, EMAIL_FROM_NAME: e.fromName || "" },
        candidate: { provider: "smtp", host, port, user: e.user, pass: e.pass, security, from: e.from, fromName: e.fromName },
        label: `${gmail ? "Gmail" : "SMTP"} · ${host}:${port}`,
    };
}
function integrationKeys(i = {}) {
    const keys = {};
    const skipped = [];
    const put = (k, v, group) => {
        if (v === undefined || v === null || String(v).trim() === "") return;
        const e = envVal(k);
        if (e && !require("./configRegistry").isPlaceholder(e)) return skipped.push(k); // environment already provides it
        keys[k] = String(v).trim();
    };
    // TMDB accepts the v3 API key or the v4 read-access token: whichever was pasted is stored under its own name.
    const tm = String(i.tmdb?.apiKey ?? "").trim();
    if (tm) put(/^eyJ/.test(tm) || tm.length > 60 ? "TMDB_READ_ACCESS_TOKEN" : "TMDB_API_KEY", tm);
    put("OMDB_API_KEY", i.omdb?.apiKey);
    put("GOOGLE_CLIENT_ID", i.google?.clientId);
    put("GOOGLE_CLIENT_SECRET", i.google?.clientSecret);
    put("GOOGLE_CALLBACK_URL", i.google?.callbackUrl);
    put("FIREBASE_SERVICE_ACCOUNT_JSON", i.firebase?.serviceAccountJson);
    return { keys, skipped };
}

/** Live checks for the Review screen. Real connections; nothing is written. */
async function review(payload) {
    if (cm.isInstalled()) throw new ConfigError("Installation is already complete.", { status: 409, code: "ALREADY_INSTALLED" });
    const n = normalise(payload);
    const checks = [];
    const add = (id, title, state, message, step) => checks.push({ id, title, status: state, message, step });

    const sf = validateServer(n);
    add("server", "Server details", Object.keys(sf).length ? "error" : "ok", Object.keys(sf).length ? Object.values(sf)[0] : "Valid", 1);
    const af = validateAdmin(n);
    add("admin", "Administrator account", Object.keys(af).length ? "error" : "ok", Object.keys(af).length ? Object.values(af)[0] : "Ready to create", 2);

    // email — a real connection test
    if (n.email) {
        const { keys, candidate } = emailKeys(n.email);
        const bad = Object.entries(keys).map(([k, v]) => [k, v]).find(([k, v]) => BY_KEY.get(k) && !BY_KEY.get(k).secret && v !== "" && !BY_KEY.get(k).validate(v).ok);
        if (bad) add("email", "Email connection", "error", `${BY_KEY.get(bad[0]).label}: ${BY_KEY.get(bad[0]).validate(bad[1]).error}`, 3);
        else {
            const r = await require("../auth/services/emailService").verifyConnection(candidate);
            add("email", "Email connection", r.ok ? "ok" : "error", r.ok ? "Connection verified" : r.message, 3);
        }
    } else add("email", "Email connection", "notice", "Skipped — sign-in codes will be printed in the server console until email is set up", 3);

    const pinErr = cm.validatePinFormat(n.pin);
    add("pin", "Configuration PIN", pinErr ? "error" : "ok", pinErr || "Set and protected", 4);

    const st = cm.status();
    const storageOk = st.ready && ["ok", "created", "env"].includes(st.masterKey);
    add("storage", "Secure storage", storageOk ? "ok" : "error", storageOk ? "Ready" : st.degraded || "The encryption key is unavailable", 6);

    // The four integrations are REQUIRED. Each must be supplied here (or already provided by the server's environment)
    // and must pass a live check — nothing is assumed to work.
    const { keys: ik } = integrationKeys(n.integrations);
    const envHas = new Set(status().envDetected);
    const specs = [
        { id: "tmdb", title: "TMDB", has: !!(ik.TMDB_API_KEY || ik.TMDB_READ_ACCESS_TOKEN) },
        { id: "omdb", title: "OMDb", has: !!ik.OMDB_API_KEY },
        { id: "google", title: "Google sign-in", has: !!(ik.GOOGLE_CLIENT_ID && ik.GOOGLE_CLIENT_SECRET) },
        { id: "firebase", title: "Firebase", has: !!ik.FIREBASE_SERVICE_ACCOUNT_JSON },
    ];
    const results = await Promise.all(specs.map((sp) => (sp.has ? tests.run(sp.id, ik) : envHas.has(sp.id) ? tests.run(sp.id, null) : Promise.resolve(null))));
    specs.forEach((sp, i) => {
        const r = results[i];
        if (!r) add(sp.id, sp.title, "error", "Required — add it to continue", 5);
        else add(sp.id, sp.title, r.ok ? "ok" : "error", r.ok ? (sp.has ? "Verified" : "Verified (from the server environment)") : r.message, 5);
    });

    const errors = checks.filter((c) => c.status === "error").length;
    return { checks, passed: checks.filter((c) => c.status === "ok").length, errors, notices: checks.filter((c) => c.status === "notice").length, canFinish: errors === 0 };
}

async function finish(payload) {
    // Phase 1 (serialised): validate + one atomic transaction. Phase 2 (after the lock is released, because
    // migrateEnv / reload take the same lock): hand env values to the store, send the first verification code.
    const { user, n } = await withLock(async () => {
        cm._.assertReady();
        await cm.loadInstall();
        if (cm.isInstalled()) throw new ConfigError("Installation is already complete.", { status: 409, code: "ALREADY_INSTALLED" });
        const rv = await review(payload);
        if (!rv.canFinish) throw new ConfigError("Fix the highlighted checks before finishing.", { status: 422, code: "CHECKS_FAILED", fields: { checks: rv.checks.filter((c) => c.status === "error") } });
        const n = normalise(payload);
        const prisma = getPrisma();
        const argon2 = require("argon2");

        const rows = {};
        const plain = (k, v) => v !== undefined && v !== "" && (rows[k] = { value: v });
        plain("SERVER_NAME", n.server.name);
        if (n.server.publicUrl) plain("SERVER_BASE_URL", BY_KEY.get("SERVER_BASE_URL").validate(n.server.publicUrl).value);
        plain("SERVER_DESCRIPTION", n.server.description);
        const em = emailKeys(n.email);
        const ik = integrationKeys(n.integrations);
        for (const [k, v] of Object.entries({ ...em.keys, ...ik.keys })) {
            const def = BY_KEY.get(k);
            if (!def || v === undefined || v === "") continue;
            const e = envVal(k);
            if (e && !require("./configRegistry").isPlaceholder(e) && def.policy !== "migratable") continue;
            if (e && !require("./configRegistry").isPlaceholder(e)) continue; // environment-managed: env wins
            const val = def.validate(v);
            if (!val.ok) throw new ConfigError(`${def.label}: ${val.error}`, { status: 422 });
            rows[k] = { value: val.value };
        }
        // The administrator address is kept with the other secure settings so "this email registers / signs in → administrator"
        // keeps working without editing .env. (An ADMIN_EMAIL that is already in the environment always wins.)
        if (!envVal("ADMIN_EMAIL")) rows.ADMIN_EMAIL = { value: n.admin.email, source: "generated" };
        if (n.email) {
            rows.EMAIL_VERIFICATION_ENABLED = { value: "true" };
            rows.AUTH_EMAIL_VERIFICATION_REQUIRED = { value: "true" };
            rows.EMAIL_PASSWORD_RECOVERY_ENABLED = { value: "true" };
        } else {
            // no provider yet: keep the historical console-fallback behaviour working and honest
            rows.EMAIL_PASSWORD_RECOVERY_ENABLED = { value: "true" };
        }

        const passwordHash = await argon2.hash(n.admin.password, { type: argon2.argon2id, memoryCost: 2 ** 16, timeCost: 3, parallelism: 1 });
        const pinHash = await argon2.hash(n.pin, { type: argon2.argon2id, memoryCost: 2 ** 16, timeCost: 3, parallelism: 1 });

        let user;
        await prisma.$transaction(async (tx) => {
            const st = await tx.installState.findUnique({ where: { id: "singleton" } });
            if (st && st.status === "complete") throw new ConfigError("Installation is already complete.", { status: 409, code: "ALREADY_INSTALLED" });
            const existing = await tx.user.findUnique({ where: { email: n.admin.email } });
            if (existing) {
                const resumable = st && st.adminUserId === existing.id && existing.role === "admin";
                if (!resumable) throw new ConfigError("That email already has an account.", { status: 409, code: "EMAIL_EXISTS" });
                user = existing; // an interrupted earlier attempt: reuse, never duplicate
            } else {
                user = await tx.user.create({ data: { email: n.admin.email, passwordHash, name: n.admin.name.slice(0, 100), role: "admin", status: "approved", emailVerified: false } });
            }
            for (const [key, { value, source }] of Object.entries(rows)) {
                const def = BY_KEY.get(key);
                const base = { key, category: def.category, isSecret: !!def.secret, source: source || "dashboard", updatedById: user.id, envFingerprint: null };
                const data = def.secret ? { ...base, ...encrypt(key, value), valuePlain: null } : { ...base, valuePlain: value, valueEnc: null, iv: null, tag: null };
                await tx.systemSetting.upsert({ where: { key }, create: data, update: data });
            }
            await tx.installState.update({
                where: { id: "singleton" },
                data: { status: "complete", legacy: false, adminUserId: user.id, initialAdminEmail: n.admin.email, pinHash, pinSetAt: new Date(), pinFailCount: 0, pinLockedUntil: null, completedAt: new Date(), configVersion: { increment: 1 }, appVersion: safeVersion() },
            });
        });
        return { user, n };
    });

    {
        await cm.loadInstall();
        await cm.reload();
        await cm.audit({ actorId: user.id, category: "general", action: "install_complete", summary: "Installation completed" });

        // Hand every eligible environment value to the encrypted store (idempotent; failures never undo the install).
        let migration = [];
        try {
            migration = await cm.migrateEnv({ actorId: user.id });
        } catch (e) {
            console.error("[Setup] environment migration failed:", e.message);
        }

        // Admin e-mail must prove ownership: send the verification code now (same path as registration).
        let codeSent = false;
        let mailError = null;
        let deliveredTo = null; // set when Resend test mode forwarded the code to the Resend account email
        try {
            const prisma = getPrisma();
            const { generateOTP, hashOTP } = require("../auth/services/otpService");
            const { sendOTPEmail } = require("../auth/services/emailService");
            await prisma.oTP.updateMany({ where: { userId: user.id, used: false, purpose: "verify" }, data: { used: true } });
            const { code, expiresAt } = generateOTP();
            await prisma.oTP.create({ data: { userId: user.id, codeHash: await hashOTP(code), expiresAt } });
            const mail = await sendOTPEmail(user.email, user.name, code);
            codeSent = mail?.success === true && !mail.fallback;
            if (mail?.redirectedTo) deliveredTo = maskEmail(mail.redirectedTo);
            if (mail && mail.success === false) mailError = mail.error || "The mail provider refused the message";
        } catch (e) {
            mailError = e.message;
            console.error("[Setup] could not issue the first verification code:", e.message);
        }
        return { installed: true, adminEmail: user.email, codeSent, deliveredTo, mailError, consoleFallback: !cm.emailProviderConfigured(), migration: migration.filter((m) => m.status !== "missing").map(({ key, status: s }) => ({ key, status: s })) };
    }
}

/** Stand-alone email test used by the wizard's "Test Connection" button. */
async function testEmail(body) {
    if (body?.useEnvironment) return require("../auth/services/emailService").verifyConnection(null); // provider supplied by .env / Docker
    const { candidate } = emailKeys(body);
    if (!candidate) throw new ConfigError("Choose an email provider first.", { status: 422 });
    return require("../auth/services/emailService").verifyConnection(candidate);
}
async function testIntegration(kind, body = {}) {
    const { keys } = integrationKeys({ [kind]: body });
    const map = { tmdb: "tmdb", omdb: "omdb", google: "google", firebase: "firebase" };
    if (!map[kind]) throw new ConfigError("Unknown integration", { status: 404 });
    if (!Object.keys(keys).length) {
        // provided by the environment already → test what is effective
        return tests.run(kind, null);
    }
    return tests.run(kind, keys);
}

module.exports = { envSatisfiesSetup, status, review, finish, testEmail, testIntegration, detectedAddress, validateServer, validateAdmin, normalise };
