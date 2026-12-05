import { api } from "./client";

// ─── Metadata (TMDB) ──────────────────────────────────────────────────────────

/** GET /api/metadata/:id — TMDB details for one file */
export function getMetadata(id) {
    return api.get(`/api/metadata/${id}`);
}

/** GET /api/metadata/enriched — all media with TMDB data attached */
export function getAllEnriched() {
    return api.get("/api/metadata/enriched");
}

/** POST /api/metadata/refresh/:id — force re-fetch TMDB for one file */
export function refreshMetadata(id) {
    return api.post(`/api/metadata/refresh/${id}`);
}

/** POST /api/metadata/refresh-all — clear entire metadata cache */
export function refreshAllMetadata() {
    return api.post("/api/metadata/refresh-all");
}

/**
 * GET /api/metadata/parse?filename=xxx
 * Debug helper — shows how a filename would be parsed.
 */
export function parseFilename(filename) {
    return api.get(`/api/metadata/parse?filename=${encodeURIComponent(filename)}`);
}

/**
 * GET /api/metadata/tv/:tmdbId/season/:seasonNumber
 * Lazy season-detail load (metadata upgrade plan, feature 10) — use this to
 * (re)fetch one season on demand, separate from the seasons grouper.js
 * already attaches eagerly at scan time. Same 7-day server-side cache.
 */
export function getSeasonDetail(tmdbId, seasonNumber) {
    return api.get(`/api/metadata/tv/${tmdbId}/season/${seasonNumber}`);
}

/**
 * GET /api/metadata/tmdb?path=…&param=… — read-only TMDB proxy on YOUR server (the TMDB key lives on the server, never in the browser).
 * `path` is the TMDB path, e.g. "/discover/movie"; `params` are the usual TMDB query parameters (api_key is never needed).
 * Rejects (503 TMDB_NOT_CONFIGURED) when the server has no TMDB key yet.
 */
export function tmdbGet(path, params = {}) {
    const q = new URLSearchParams({ path });
    Object.entries(params).forEach(([k, v]) => v != null && v !== "" && q.set(k, String(v)));
    return api.get(`/api/metadata/tmdb?${q}`);
}
