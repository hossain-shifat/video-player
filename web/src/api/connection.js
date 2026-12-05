/**
 * web/src/Api/connection.js — automatic backend discovery.
 *
 * Nobody has to type a backend URL. The browser works out where FLUX's API lives, proves it with a real
 * request, remembers the answer, and hands every other module one resolver (getApiBase / resolveApiUrl).
 *
 * Resolution order (first candidate that answers GET /api/discovery as FLUX wins):
 *   1. the address that worked last time (localStorage)          — instant on repeat visits
 *   2. same origin ("")                                          — Vite proxy, nginx / CasaOS / Docker reverse proxy, Express serving the build
 *   3. VITE_API_URL if the developer set one                     — optional override, never required
 *   4. <this page's host>:<API port>                             — LAN / separate-origin deployments (port 5000 or VITE_API_PORT)
 * Nothing here hard-codes an IP or "localhost". Pages opened over HTTPS never try plain-http candidates
 * (mixed content) — they must be reverse-proxied, which is candidate 2.
 *
 * Reports (never fakes) the state: connected only after a real response from the backend.
 */

import { applyMounts } from "./endpoints";

const LS_BASE = "flux.api.base";
const SUPPORTED_API_VERSION = 1;
const PROBE_TIMEOUT_MS = 3500;

const ENV_URL = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");
const ENV_PORT = import.meta.env.VITE_API_PORT || "5000";
const PAGE = typeof window !== "undefined" ? window.location : null;
const PAGE_IS_HTTPS = !!PAGE && PAGE.protocol === "https:";

const read = (k) => {
    try {
        return localStorage.getItem(k);
    } catch {
        return null;
    }
};
const write = (k, v) => {
    try {
        v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v);
    } catch {
        /* private mode */
    }
};
const clean = (b) => (typeof b === "string" ? b.replace(/\/+$/, "") : "");

// Synchronous best guess so modules that run at import time already point somewhere sensible.
function initialBase() {
    const stored = clean(read(LS_BASE) ?? "");
    if (read(LS_BASE) !== null && (!PAGE_IS_HTTPS || stored === "" || stored.startsWith("https://"))) return stored;
    if (ENV_URL && (!PAGE_IS_HTTPS || ENV_URL.startsWith("https://"))) return ENV_URL;
    return ""; // same origin (Vite dev proxy / reverse proxy / backend-served build)
}

let base = initialBase();
export { base as API_BASE }; // live binding for modules that want the raw value
let state = { status: "connecting", base, via: "initial", apiVersion: null, serverName: null, error: null, checkedAt: null, discovery: null };
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn(state));

export const getApiBase = () => base;
export const getConnection = () => state;
export const subscribeConnection = (fn) => (listeners.add(fn), () => listeners.delete(fn));

/** Absolute URL for a backend path (JSON or media): honours the discovered base. */
export function resolveApiUrl(path) {
    if (/^https?:\/\//i.test(path)) return path;
    return `${base}${path.startsWith("/") ? "" : "/"}${path}`;
}
/** True when `url` points at the FLUX backend (relative, discovered base, or the server's configured public URL). */
export function isApiUrl(url) {
    if (!url) return false;
    if (url.startsWith("/")) return true;
    if (base && url.startsWith(base)) return true;
    const pub = state.discovery?.publicUrl;
    return !!pub && url.startsWith(pub);
}

function candidates() {
    const list = [];
    const add = (b, via) => {
        b = clean(b);
        if (b && PAGE_IS_HTTPS && !b.startsWith("https://")) return; // mixed content would be blocked anyway
        if (!list.some((c) => c.base === b)) list.push({ base: b, via });
    };
    const stored = read(LS_BASE);
    if (stored !== null) add(stored, "remembered");
    add("", "same-origin");
    if (ENV_URL) add(ENV_URL, "VITE_API_URL");
    if (PAGE && !PAGE_IS_HTTPS) add(`${PAGE.protocol}//${PAGE.hostname}:${ENV_PORT}`, "page-host");
    return list;
}

async function probe(candidate, signal) {
    const url = `${candidate.base}/api/discovery`;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), PROBE_TIMEOUT_MS);
    const abort = () => ctl.abort();
    signal?.addEventListener("abort", abort);
    try {
        const res = await fetch(url, { signal: ctl.signal, credentials: "omit", cache: "no-store", headers: { Accept: "application/json" } });
        if (!res.ok) return { ok: false, kind: res.status === 404 ? "not-flux" : "http", status: res.status };
        let body = null;
        try {
            body = await res.json();
        } catch {
            return { ok: false, kind: "not-flux" }; // e.g. the SPA's index.html
        }
        if (!body || body.app !== "flux") return { ok: false, kind: "not-flux" };
        if (typeof body.apiVersion === "number" && body.apiVersion > SUPPORTED_API_VERSION) return { ok: false, kind: "incompatible", body };
        return { ok: true, body };
    } catch (e) {
        if (e?.name === "AbortError") return { ok: false, kind: "timeout" };
        // A cross-origin fetch that throws is either "server down" or "CORS blocked". Tell them apart with an opaque request.
        if (candidate.base) {
            try {
                await fetch(`${candidate.base}/health`, { mode: "no-cors", signal: ctl.signal });
                return { ok: false, kind: "cors" };
            } catch {
                /* really unreachable */
            }
        }
        return { ok: false, kind: "unreachable" };
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
    }
}

const MESSAGES = {
    cors: "The server answered, but it refused this page's address (CORS). Add this address to Allowed origins, or open FLUX through the server's own address.",
    unreachable: "Cannot reach the FLUX server. Check that it is running and that this device can reach it.",
    timeout: "The FLUX server did not answer in time.",
    "not-flux": "Something answered, but it is not a FLUX server.",
    incompatible: "This web app is older than the server's API. Update the web app.",
    http: "The server returned an unexpected error.",
};

let inflight = null;
/** Discover (or re-discover) the backend. Resolves with the connection state; never throws. */
export function initConnection({ force = false } = {}) {
    if (inflight && !force) return inflight;
    inflight = (async () => {
        state = { ...state, status: "connecting", error: null };
        emit();
        let firstFailure = null;
        for (const c of candidates()) {
            const r = await probe(c);
            if (r.ok) {
                base = c.base;
                write(LS_BASE, base);
                applyMounts(r.body.mounts, r.body.prefixes);
                state = { status: "connected", base, via: c.via, apiVersion: r.body.apiVersion, serverName: r.body.name || "FLUX", error: null, checkedAt: Date.now(), discovery: r.body };
                emit();
                return state;
            }
            if (!firstFailure || (r.kind === "cors" && firstFailure.kind !== "cors") || r.kind === "incompatible") firstFailure = { ...r, base: c.base };
        }
        const kind = firstFailure?.kind || "unreachable";
        state = { ...state, status: "error", error: { kind, message: MESSAGES[kind] || MESSAGES.unreachable, tried: candidates().map((c) => c.via) }, checkedAt: Date.now() };
        emit();
        return state;
    })().finally(() => {
        inflight = null;
    });
    return inflight;
}

/** Deeper check used by the setup wizard: discovery + /health + one real API request, each reported separately. */
export async function verifyConnection() {
    const s = await initConnection({ force: true });
    if (s.status !== "connected") return { ok: false, steps: [{ name: "Reach the server", ok: false, detail: s.error?.message }] };
    const steps = [{ name: "Reach the server", ok: true, detail: s.base || "same address as this page" }];
    try {
        const h = await fetch(`${base}/health`, { cache: "no-store" });
        steps.push({ name: "Health check", ok: h.ok, detail: h.ok ? "Healthy" : `HTTP ${h.status}` });
    } catch {
        steps.push({ name: "Health check", ok: false, detail: "No answer" });
    }
    steps.push({ name: "API version", ok: true, detail: `v${s.apiVersion} · FLUX ${s.discovery?.version || ""}`.trim() });
    return { ok: steps.every((x) => x.ok), steps, state: s };
}
