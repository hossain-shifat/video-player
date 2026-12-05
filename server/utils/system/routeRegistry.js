"use strict";

/**
 * utils/system/routeRegistry.js — builds the API endpoint registry FROM the running Express app.
 *
 * Nothing is declared by hand: it walks app.router.stack (and every mounted sub-router), so a route that is
 * added, removed or moved in the backend shows up here automatically with its real method + path.
 * Access is read from the middleware actually attached to the route:
 *   authenticateJWT in the chain → "auth", requireRole("admin") → "admin", validateStreamToken → "token".
 * The public discovery document only receives mount prefixes that contain at least one non-admin route;
 * the full method+path list is served to administrators only.
 */

/**
 * Express 5 (router 2.x) no longer keeps a layer's mount path — `app.use("/api/library", router)` would show up as "/".
 * So the path is recorded at registration time: Router.prototype.use is wrapped once and stores it on the layers it creates (layer.rawPath).
 * This module must therefore load BEFORE the first app.use(path, …) (server.js requires it right after express).
 */
let _installed = false;
function install() {
    if (_installed) return;
    _installed = true;
    try {
        const Router = require(require.resolve("router", { paths: [require("path").dirname(require.resolve("express"))] }));
        const proto = Router.prototype;
        const original = proto.use;
        if (typeof original !== "function" || original.__fluxPaths) return;
        proto.use = function use(first) {
            const before = this.stack.length;
            const result = original.apply(this, arguments);
            const mount = typeof first === "string" || first instanceof RegExp || Array.isArray(first) ? first : "/";
            for (let i = before; i < this.stack.length; i++) if (this.stack[i].rawPath === undefined) this.stack[i].rawPath = mount;
            return result;
        };
        proto.use.__fluxPaths = true;
    } catch {
        /* older Express: layers still carry their own path */
    }
}
install();

const METHODS = ["get", "post", "put", "patch", "delete", "head", "options"];
const NAMES_AUTH = new Set(["authenticateJWT", "authenticateOptional"]);
const NAMES_TOKEN = new Set(["validateStreamToken", "requirePlaybackAccess"]);

const pathToString = (p) => (p instanceof RegExp ? p.toString() : Array.isArray(p) ? p.map(pathToString).join("|") : String(p ?? "/"));
const join = (a, b) => {
    const x = pathToString(a);
    const y = pathToString(b);
    if (y === "/" || y === "") return x || "/";
    return ((x === "/" ? "" : x.replace(/\/+$/, "")) + (y.startsWith("/") ? y : "/" + y)) || "/";
};

function access(chain) {
    let level = "public";
    for (const c of chain) {
        const fn = c.fn;
        if (NAMES_AUTH.has(fn.name)) level = level === "public" ? "auth" : level;
        if (NAMES_TOKEN.has(fn.name) && level === "public") level = "token";
        if (Array.isArray(fn.roles) && fn.roles.includes("admin")) level = "admin";
    }
    return level;
}

function walk(stack, prefix, inherited, out) {
    const chain = [...inherited];
    for (const layer of stack) {
        const raw = layer.rawPath ?? layer.path ?? "/";
        if (layer.route) {
            const full = join(prefix, layer.route.path);
            const mw = layer.route.stack.map((l) => ({ fn: l.handle, at: prefix }));
            const applicable = chain.filter((c) => full.startsWith(c.at === "/" ? "" : c.at));
            const level = access([...applicable, ...mw]);
            for (const m of METHODS) if (layer.route.methods?.[m]) out.push({ method: m.toUpperCase(), path: full, access: level });
            if (layer.route.methods?._all) out.push({ method: "ALL", path: full, access: level });
        } else if (layer.handle && Array.isArray(layer.handle.stack)) {
            const child = join(prefix, raw);
            walk(layer.handle.stack, child, chain, out);
        } else if (layer.handle) {
            chain.push({ fn: layer.handle, at: join(prefix, raw) === "/" ? "/" : join(prefix, raw) });
        }
    }
}

function build(app) {
    const out = [];
    const root = app.router || app._router;
    if (root?.stack) walk(root.stack, "/", [], out);
    // de-duplicate (a route reachable twice)
    const seen = new Set();
    return out.filter((r) => !seen.has(r.method + r.path) && seen.add(r.method + r.path));
}

// "/api/library" → "library", "/auth" → "auth", "/stream/share" stays under "stream"
function mountName(p) {
    const seg = p.split("/").filter(Boolean);
    if (!seg.length) return "root";
    if (seg[0] === "api") return seg[1] || "api";
    return seg[0];
}
/** { name: "/prefix" } for every first-level mount that has at least one non-admin route. */
function publicMounts(routes) {
    const best = {};
    for (const r of routes) {
        if (r.access === "admin") continue;
        const seg = r.path.split("/").filter(Boolean);
        if (!seg.length || /[*()|]/.test(seg[0])) continue;
        const prefix = seg[0] === "api" && seg[1] ? `/api/${seg[1]}` : `/${seg[0]}`;
        if (/:/.test(prefix) || /^\/(api\/)?(config|setup|discovery|system|admin-dashboard|sysinfo)$/.test(prefix)) continue;
        best[mountName(prefix)] = prefix;
    }
    return best;
}

/** Every distinct first-level public prefix (a name can be shared by two prefixes, e.g. /auth and /api/auth). */
function publicPrefixes(routes) {
    const set = new Set();
    for (const r of routes) {
        if (r.access === "admin") continue;
        const seg = r.path.split("/").filter(Boolean);
        if (!seg.length || /[*()|:]/.test(seg[0])) continue;
        const prefix = seg[0] === "api" && seg[1] ? `/api/${seg[1]}` : `/${seg[0]}`;
        if (/:/.test(prefix) || /^\/(api\/)?(config|setup|discovery|system|admin-dashboard|sysinfo)$/.test(prefix)) continue;
        set.add(prefix);
    }
    return [...set].sort();
}

let _cache = null;
function get(app) {
    if (!_cache) _cache = build(app);
    return _cache;
}
module.exports = { build, get, install, publicMounts, publicPrefixes, reset: () => (_cache = null) };
