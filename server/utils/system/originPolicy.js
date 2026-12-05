"use strict";

/**
 * utils/system/originPolicy.js — which browser origins may call the API (CORS) and which hosts we may
 * describe as "ours". Rules, in order:
 *   1. ALLOWED_ORIGINS (explicit list; default http://localhost:5173 as before)
 *   2. the configured public URL (SERVER_BASE_URL) and APP_URL
 *   3. the server's OWN addresses — loopback, this machine's network-interface IPs, its host name —
 *      on any port. A page loaded from the server's own LAN address is by definition the FLUX frontend;
 *      this is what removes the need to hand-edit ALLOWED_ORIGINS for LAN / Docker / CasaOS access.
 * Nothing is derived from the request's Host or X-Forwarded-* headers, so a client cannot talk its way in.
 */

const os = require("os");
const cm = require("../../config/configManager");

let _own = { at: 0, set: new Set() };
function ownHosts() {
    if (Date.now() - _own.at < 30_000) return _own.set;
    const set = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
    set.add(os.hostname().toLowerCase());
    set.add(os.hostname().toLowerCase() + ".local");
    for (const list of Object.values(os.networkInterfaces())) for (const i of list || []) if (!i.internal || i.address) set.add(i.family === "IPv6" ? `[${i.address}]` : i.address);
    _own = { at: Date.now(), set };
    return set;
}
const originOf = (u) => {
    try {
        return new URL(u).origin;
    } catch {
        return null;
    }
};
function explicitOrigins() {
    const list = String(cm.get("ALLOWED_ORIGINS") || "http://localhost:5173").split(",").map((s) => s.trim()).filter(Boolean);
    for (const extra of [cm.get("SERVER_BASE_URL"), process.env.APP_URL]) {
        const o = originOf(extra || "");
        if (o) list.push(o);
    }
    return new Set(list.map((o) => originOf(o) || o));
}
function isOriginAllowed(origin) {
    if (!origin) return true; // same-origin / non-browser clients
    if (explicitOrigins().has(origin)) return true;
    let u;
    try {
        u = new URL(origin);
    } catch {
        return false;
    }
    if (!/^https?:$/.test(u.protocol)) return false;
    return ownHosts().has(u.hostname.toLowerCase()) || ownHosts().has(`[${u.hostname.replace(/^\[|\]$/g, "")}]`);
}
/** A host the server may safely echo back as "where you reached me". */
function isOwnHost(host) {
    if (!host) return false;
    const h = String(host).replace(/:\d+$/, "").toLowerCase();
    if (ownHosts().has(h)) return true;
    const pub = originOf(cm.get("SERVER_BASE_URL") || "");
    return !!pub && new URL(pub).hostname.toLowerCase() === h;
}
/**
 * The base URL to put in links handed to clients (stream URLs…). A configured public URL wins unless it is a
 * loopback address and the request arrived through one of this server's real addresses (LAN / Docker /
 * CasaOS) — then the address the client actually used is echoed. Host is only trusted if it is ours.
 */
function publicBaseUrl(req) {
    const configured = (cm.get("SERVER_BASE_URL") || "").replace(/\/+$/, "");
    const loopback = (u) => {
        try {
            return /^(localhost|127\.|\[?::1\]?$)/.test(new URL(u).hostname);
        } catch {
            return true;
        }
    };
    if (configured && !loopback(configured)) return configured;
    const host = req?.get?.("host");
    if (host && isOwnHost(host)) return `${req.protocol}://${host}`;
    return configured || `http://localhost:${process.env.PORT || 5000}`;
}

/** First configured frontend origin (used for OAuth redirects & e-mail links) — unchanged semantics. */
const primaryFrontendOrigin = () => [...explicitOrigins()][0] || "http://localhost:5173";

module.exports = { isOriginAllowed, isOwnHost, ownHosts, primaryFrontendOrigin, publicBaseUrl };
