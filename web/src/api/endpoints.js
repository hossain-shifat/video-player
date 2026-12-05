/**
 * web/src/Api/endpoints.js — the single frontend registry of backend mount prefixes.
 *
 * The backend is the source of truth: GET /api/discovery returns the mount prefixes that the running Express
 * app really has (generated from its router stack — nothing is declared by hand on the server). The values
 * below are only the FALLBACK used before discovery answers (or against an older server) and are the paths the
 * existing Api modules already use.
 *
 * Call sites keep writing "/api/library/…"; the axios request interceptor (client.js → rewritePath) swaps the
 * prefix for whatever the server reports, so a moved route needs no frontend edit. New code should prefer ep().
 */

export const DEFAULT_MOUNTS = Object.freeze({
    auth: "/auth",
    admin: "/admin",
    sessions: "/api/sessions",
    ids: "/api/ids",
    library: "/api/library",
    media: "/api/media",
    metadata: "/api/metadata",
    mediainfo: "/api/mediainfo",
    permissions: "/api/permissions",
    history: "/api/history",
    watchtime: "/api/watchtime",
    user: "/api/user",
    recommendations: "/api/recommendations",
    categories: "/api/categories",
    live: "/api/live",
    trailers: "/api/trailers",
    reviews: "/api/reviews",
    notifications: "/api/notifications",
    stream: "/stream",
    s: "/s",
    config: "/api/config",
    setup: "/api/setup",
    discovery: "/api/discovery",
});

let mounts = { ...DEFAULT_MOUNTS };

/** Prefix for a module, e.g. ep("library") → "/api/library". */
export const ep = (name) => mounts[name] ?? DEFAULT_MOUNTS[name] ?? `/${name}`;

/** Merge the server-reported mounts (only safe, same-origin-relative prefixes are accepted). */
export function applyMounts(serverMounts, serverPrefixes) {
    if (!serverMounts || typeof serverMounts !== "object") return;
    const safe = (p) => typeof p === "string" && /^\/[A-Za-z0-9._~\-/]*$/.test(p) && !p.includes("//");
    // A prefix the app already uses is kept whenever the server still has it — a name can map to two prefixes
    // (e.g. /auth and /api/auth), and a request must never be silently moved onto the wrong one.
    const have = new Set(Array.isArray(serverPrefixes) ? serverPrefixes.filter(safe) : []);
    const next = { ...DEFAULT_MOUNTS };
    for (const [name, def] of Object.entries(DEFAULT_MOUNTS)) {
        const reported = serverMounts[name];
        if (have.size ? have.has(def) : reported === def) continue; // default still exists → keep
        if (safe(reported) && (!have.size || have.has(reported))) next[name] = reported; // moved → follow the server
    }
    mounts = next;
}
export const currentMounts = () => ({ ...mounts });

// Longest default prefix first so "/api/admin-dashboard" is never mistaken for "/api/admin…".
const ORDERED = Object.entries(DEFAULT_MOUNTS).sort((a, b) => b[1].length - a[1].length);

/** "/api/library/3" → the server's current prefix for "library" + "/3". Unknown paths pass through untouched. */
export function rewritePath(url) {
    if (typeof url !== "string" || !url.startsWith("/")) return url;
    for (const [name, def] of ORDERED) {
        if (url === def || url.startsWith(def + "/") || url.startsWith(def + "?")) {
            const cur = mounts[name];
            return cur && cur !== def ? cur + url.slice(def.length) : url;
        }
    }
    return url;
}
