"use strict";

/**
 * config/configTests.js — real connection tests for each integration.
 * Every test accepts an optional `candidate` (values typed in the form but not saved yet) and falls back to
 * the effective configuration. Results never contain secrets. Nothing here reports success unless a real
 * request/handshake succeeded.
 */

const { spawn } = require("child_process");
const dns = require("dns").promises;
const net = require("net");
const cm = require("./configManager");
const { validators } = require("./configRegistry");

const UA = { "User-Agent": "FLUX-config-test" };

async function fetchJson(url, opts = {}, timeoutMs = 10000) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
        const res = await fetch(url, { ...opts, headers: { ...UA, ...(opts.headers || {}) }, signal: ctl.signal });
        let body = null;
        try {
            body = await res.json();
        } catch {
            /* non-JSON */
        }
        return { status: res.status, ok: res.ok, body };
    } catch (e) {
        return { status: 0, ok: false, error: e.name === "AbortError" ? "The request timed out" : "Could not reach the service (check internet access / DNS)" };
    } finally {
        clearTimeout(t);
    }
}
const pick = (cand, key) => (cand && cand[key] !== undefined && cand[key] !== "" ? cand[key] : cm.get(key));

// ── SSRF guard for user-supplied hosts (SMTP). Link-local / metadata / unspecified / multicast are refused. ──
function isBlockedIp(ip) {
    if (net.isIPv4(ip)) {
        const [a, b] = ip.split(".").map(Number);
        return a === 0 || a === 169 && b === 254 || a >= 224;
    }
    const l = ip.toLowerCase();
    return l === "::" || l.startsWith("fe80:") || l.startsWith("ff") || l.startsWith("::ffff:169.254.");
}
async function assertSafeHost(host) {
    const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => []);
    if (!addrs.length) throw new Error(`Could not resolve ${host}`);
    for (const a of addrs) if (isBlockedIp(a.address)) throw new Error("That address is not allowed");
}

const tests = {
    async tmdb(cand) {
        const token = pick(cand, "TMDB_READ_ACCESS_TOKEN");
        const key = pick(cand, "TMDB_API_KEY");
        if (!token && !key) return { ok: false, message: "No TMDB credential is configured" };
        const url = new URL("https://api.themoviedb.org/3/configuration");
        const headers = {};
        if (token) headers.Authorization = `Bearer ${token}`;
        else url.searchParams.set("api_key", key);
        const r = await fetchJson(url, { headers });
        if (r.error) return { ok: false, message: r.error };
        if (r.ok) return { ok: true, message: "TMDB accepted the credential", detail: { method: token ? "read access token" : "API key" } };
        if (r.status === 401) return { ok: false, message: "TMDB rejected the credential (invalid key or token)" };
        return { ok: false, message: `TMDB returned HTTP ${r.status}` };
    },

    async omdb(cand) {
        const key = pick(cand, "OMDB_API_KEY");
        if (!key) return { ok: false, message: "No OMDb key is configured" };
        const url = new URL("https://www.omdbapi.com/");
        url.searchParams.set("apikey", key);
        url.searchParams.set("i", "tt0111161");
        const r = await fetchJson(url);
        if (r.error) return { ok: false, message: r.error };
        if (r.body?.Response === "True") return { ok: true, message: "OMDb accepted the key" };
        if (r.status === 401 || /invalid api key/i.test(r.body?.Error || "")) return { ok: false, message: "OMDb rejected the key" };
        if (/limit/i.test(r.body?.Error || "")) return { ok: false, message: "The key is valid but its daily limit is used up" };
        return { ok: false, message: r.body?.Error || `OMDb returned HTTP ${r.status}` };
    },

    // Real credential check: ask Google's token endpoint to redeem a bogus code. "invalid_grant" means the
    // client id + secret were accepted; "invalid_client" means they were not.
    async google(cand) {
        const id = pick(cand, "GOOGLE_CLIENT_ID");
        const secret = pick(cand, "GOOGLE_CLIENT_SECRET");
        const cb = pick(cand, "GOOGLE_CALLBACK_URL") || `http://localhost:${cm.getInt("PORT", 5000)}/auth/google/callback`;
        if (!id || !secret) return { ok: false, message: "Client ID and client secret are both required" };
        if (!/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/i.test(id)) return { ok: false, message: "The client ID does not look like a Google client ID (…apps.googleusercontent.com)" };
        const cbCheck = validators.vUrl()(cb);
        if (!cbCheck.ok) return { ok: false, message: "Callback URL: " + cbCheck.error };
        const r = await fetchJson("https://oauth2.googleapis.com/token", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ code: "flux-config-test", client_id: id, client_secret: secret, redirect_uri: cb, grant_type: "authorization_code" }),
        });
        if (r.error) return { ok: false, message: r.error };
        const err = r.body?.error;
        if (err === "invalid_grant") return { ok: true, message: "Google accepted the client credentials", detail: { callbackMatchesPath: /\/auth\/google\/callback$/.test(cb) } };
        if (err === "invalid_client") return { ok: false, message: "Google rejected the client ID or secret" };
        if (err === "redirect_uri_mismatch") return { ok: false, message: "The callback URL is not registered for this client in Google Cloud" };
        return { ok: false, message: r.body?.error_description || `Google returned HTTP ${r.status}` };
    },

    // Initialise a throw-away Firebase app and do a dry-run send (nothing is delivered).
    async firebase(cand) {
        const raw = pick(cand, "FIREBASE_SERVICE_ACCOUNT_JSON");
        let acct = null;
        if (raw) {
            const v = validators.vServiceAccount(raw);
            if (!v.ok) return { ok: false, message: v.error };
            acct = JSON.parse(v.value);
        } else if (cm.get("FIREBASE_SERVICE_ACCOUNT_PATH")) {
            try {
                const fs = require("fs");
                const path = require("path");
                const p = cm.get("FIREBASE_SERVICE_ACCOUNT_PATH");
                acct = JSON.parse(fs.readFileSync(path.isAbsolute(p) ? p : path.resolve(__dirname, "..", p), "utf8"));
            } catch (e) {
                return { ok: false, message: "The service-account file could not be read" };
            }
        } else return { ok: false, message: "No Firebase service account is configured" };
        if (acct.private_key) acct.private_key = acct.private_key.replace(/\\n/g, "\n");
        let appMod, msgMod;
        try {
            appMod = require("firebase-admin/app");
            msgMod = require("firebase-admin/messaging");
        } catch {
            return { ok: false, message: "firebase-admin is not installed on the server" };
        }
        let app;
        try {
            app = appMod.initializeApp({ credential: appMod.cert(acct) }, "flux-cfg-test-" + Date.now());
            await msgMod.getMessaging(app).send({ token: "flux-connectivity-check", data: { ping: "1" } }, true);
            return { ok: true, message: "Firebase accepted the credentials", detail: { projectId: acct.project_id } };
        } catch (e) {
            const code = e.code || "";
            if (/invalid-argument|registration-token-not-registered|invalid-registration-token/.test(code)) return { ok: true, message: "Firebase accepted the credentials", detail: { projectId: acct.project_id } };
            if (/network|ENOTFOUND|ETIMEDOUT/i.test(code + e.message)) return { ok: false, message: "Could not reach Google (check outbound HTTPS)" };
            if (/third-party-auth|authentication|credential|permission|unauthenticated/i.test(code + e.message)) return { ok: false, message: "Firebase rejected the service account" };
            return { ok: false, message: "Firebase check failed" + (code ? ` (${code})` : "") };
        } finally {
            try {
                await app?.delete();
            } catch {
                /* ignore */
            }
        }
    },

    async ffmpeg() {
        const bin = process.env.FFMPEG_PATH || "ffmpeg";
        const run = (cmd, args) =>
            new Promise((resolve) => {
                let out = "";
                let p;
                try {
                    p = spawn(cmd, args, { windowsHide: true });
                } catch {
                    return resolve(null);
                }
                const t = setTimeout(() => {
                    p.kill();
                    resolve(null);
                }, 8000);
                p.stdout.on("data", (d) => (out += d));
                p.on("error", () => (clearTimeout(t), resolve(null)));
                p.on("close", (code) => (clearTimeout(t), resolve(code === 0 ? out : null)));
            });
        const out = await run(bin, ["-version"]);
        if (!out) return { ok: false, message: "FFmpeg was not found or did not run", detail: { available: false } };
        const version = (out.match(/ffmpeg version (\S+)/i) || [])[1] || "unknown";
        const where = process.platform === "win32" ? "where" : "which";
        const found = process.env.FFMPEG_PATH ? process.env.FFMPEG_PATH : ((await run(where, [bin])) || bin).split(/\r?\n/)[0].trim();
        return { ok: true, message: "FFmpeg runs correctly", detail: { available: true, version, path: found } };
    },
};

async function run(target, candidate = null) {
    const fn = tests[target];
    if (!fn) throw new cm.ConfigError("Unknown test", { status: 404 });
    let result;
    try {
        result = await fn(candidate);
    } catch (e) {
        result = { ok: false, message: "The test could not be completed" };
    }
    return result;
}

module.exports = { run, assertSafeHost, isBlockedIp, fetchJson };
