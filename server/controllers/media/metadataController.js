"use strict";

const { readFolders } = require("./libraryController");
const { getAllCached, findById } = require("../../utils/media/mediaCache");
const { getMetadata, invalidate, invalidateAll, getCachedSeason, setCachedSeason, markOmdbSeasonsStale } = require("../../metadata/metadataStore");
const { parseFilename } = require("../../metadata/nameParser");
const { getSeasonDetails, tmdbFetch, isTmdbConfigured } = require("../../metadata/tmdb");
const { getMediaInfo: _getMediaInfoRaw, invalidate: invalidateMediaInfo } = require("../../utils/media/mediaInfoStore");

// ── NEW: mediaInfo (ffprobe) failure must never take down metadata ─────────
// getOne()/refreshOne() below await getMetadata() and getMediaInfo() together
// in Promise.all. If ffprobe is missing/misconfigured, or a file is
// unreadable, _getMediaInfoRaw() can reject — and Promise.all fails the
// WHOLE request on that one rejection, even though TMDB metadata had
// already succeeded. That's the "metadata not loaded" symptom. This wraps
// the raw import so a probe failure degrades to mediaInfo: null instead of
// failing the endpoint. mediaInfoStore.js itself is untouched.
async function getMediaInfo(file) {
    try {
        return await _getMediaInfoRaw(file);
    } catch (err) {
        console.error(`[MediaInfo] probe failed for "${file.name}", continuing without it:`, err.message);
        return null;
    }
}

// GET /api/metadata/:id — returns metadata + mediaInfo for one file, fetching TMDB/ffprobe if needed
async function getOne(req, res) {
    try {
        const folders = await readFolders();
        const file = await findById(folders, req.params.id);
        if (!file) return res.status(404).json({ error: "Media not found" });

        const [metadata, mediaInfo] = await Promise.all([getMetadata(file), getMediaInfo(file)]);

        return res.json({ id: file.id, name: file.name, metadata, mediaInfo });
    } catch (err) {
        console.error("[Metadata] getOne error:", err);
        return res.status(500).json({ error: "Failed to get metadata" });
    }
}

// POST /api/metadata/refresh/:id — clears cache for one file and re-fetches TMDB + ffprobe
async function refreshOne(req, res) {
    try {
        const folders = await readFolders();
        const file = await findById(folders, req.params.id);
        if (!file) return res.status(404).json({ error: "Media not found" });

        invalidate(file.id);
        invalidateMediaInfo(file.id);

        const [metadata, mediaInfo] = await Promise.all([getMetadata(file), getMediaInfo(file)]);

        // Series: also refresh its OMDb episode ratings. Old values stay visible until the background refetch replaces them.
        if (metadata?.imdbId) markOmdbSeasonsStale(metadata.imdbId);

        return res.json({ id: file.id, name: file.name, metadata, mediaInfo });
    } catch (err) {
        console.error("[Metadata] refreshOne error:", err);
        return res.status(500).json({ error: "Failed to refresh metadata" });
    }
}

// POST /api/metadata/refresh-all — clears entire cache and re-fetches all (slow, use sparingly)
async function refreshAll(req, res) {
    try {
        invalidateAll(); // also marks cached OMDb episode ratings stale (kept, refreshed in the background)
        return res.json({ message: "Metadata cache cleared. Entries will be re-fetched on next request." });
    } catch (err) {
        console.error("[Metadata] refreshAll error:", err);
        return res.status(500).json({ error: "Failed to clear metadata cache" });
    }
}

// GET /api/metadata/parse?filename=xxx — debug helper: shows how a filename would be parsed
async function parseDebug(req, res) {
    const { filename } = req.query;
    if (!filename) return res.status(400).json({ error: "filename query param required" });
    return res.json(parseFilename(filename));
}

// GET /api/media/enriched — returns full media list with metadata attached (may be slow first time)
// NOTE: mediaInfo intentionally NOT attached here — running ffprobe over an
// entire library on one request would be extremely slow. mediaInfo is fetched
// lazily per-file via getOne() above (same lazy pattern as TMDB metadata).
async function getAllEnriched(req, res) {
    try {
        const folders = await readFolders();
        const { allMedia } = await getAllCached(folders);

        // Enrich each file — cache hits are instant, misses call TMDB
        const enriched = await Promise.all(
            allMedia.map(async (file) => {
                const metadata = await getMetadata(file);
                return { ...file, metadata };
            }),
        );

        return res.json({ total: enriched.length, media: enriched });
    } catch (err) {
        console.error("[Metadata] getAllEnriched error:", err);
        return res.status(500).json({ error: "Failed to get enriched media" });
    }
}

// ── NEW (metadata upgrade plan, feature 10 — lazy season details) ──────────
// GET /api/metadata/tv/:tmdbId/season/:seasonNumber
//
// grouper.js already eagerly fetches + persistently caches EVERY season for
// every series/anime group at scan time (getCachedSeason/setCachedSeason) —
// that is a standing constraint (grouper.js is never modified) and is left
// exactly as-is. This endpoint exists ALONGSIDE that, for the frontend to
// explicitly (re)request one season's detail on demand — e.g. a season TMDB
// didn't have data for yet, or to refresh a single season without a full
// library refresh-all. It reuses the exact same 7-day persistent season
// cache grouper.js already writes to, so the two never fight or duplicate
// TMDB calls for the same tmdbId+season.
// A season is only usable when TMDB gave it a real number AND at least one episode.
function _isValidSeason(season) {
    return Boolean(season) && Number.isInteger(season.seasonNumber) && Array.isArray(season.episodes) && season.episodes.length > 0;
}

async function getSeasonLazy(req, res) {
    try {
        const tmdbId = parseInt(req.params.tmdbId, 10);
        const seasonNumber = parseInt(req.params.seasonNumber, 10);

        if (!Number.isInteger(tmdbId) || tmdbId <= 0) {
            return res.status(400).json({ error: "Invalid tmdbId" });
        }
        if (!Number.isInteger(seasonNumber) || seasonNumber < 0) {
            return res.status(400).json({ error: "Invalid season number" });
        }

        // ?refresh=true bypasses the persistent season cache (manual Refresh button).
        const forceRefresh = req.query.refresh === "true";

        let season = forceRefresh ? null : await getCachedSeason(tmdbId, seasonNumber);
        // A cached entry that is empty/invalid is not trusted — refetch it.
        if (!_isValidSeason(season)) {
            season = await getSeasonDetails(tmdbId, seasonNumber);
            // Only persist real seasons — never cache an empty/placeholder one.
            if (_isValidSeason(season)) await setCachedSeason(tmdbId, seasonNumber, season);
        }

        if (!_isValidSeason(season)) return res.status(404).json({ error: "Season not found" });
        return res.json({ season });
    } catch (err) {
        console.error("[Metadata] getSeasonLazy error:", err);
        return res.status(500).json({ error: "Failed to get season details" });
    }
}

// GET /api/metadata/tmdb/:kind/:tmdbId — server-side TMDB proxy for titles NOT in the
// library (MediaDetails "tmdb-movie-123" / "tmdb-tv-456" ids). Uses the server's
// tmdbFetch so the TMDB credential never reaches the browser bundle or network tab.
async function getTmdbItem(req, res) {
    try {
        const { kind } = req.params;
        const tmdbId = parseInt(req.params.tmdbId, 10);

        if (kind !== "movie" && kind !== "tv") return res.status(400).json({ error: "Invalid kind" });
        if (!Number.isInteger(tmdbId) || tmdbId <= 0) return res.status(400).json({ error: "Invalid tmdbId" });

        const data = await tmdbFetch(`/${kind}/${tmdbId}`, { append_to_response: "credits,videos,external_ids" });
        if (!data) return res.status(404).json({ error: "Media not found" });
        return res.json(data);
    } catch (err) {
        console.error("[Metadata] getTmdbItem error:", err.message);
        return res.status(404).json({ error: "Media not found" });
    }
}

// ─── Read-only TMDB proxy for the web app ───────────────────────────────────────
// GET /api/metadata/tmdb?path=/discover/movie&sort_by=popularity.desc&page=1 …
// The browser never holds a TMDB key: Banner, Discover, Person pages ask the SERVER, which uses the key from setup / Settings.
// Only a fixed list of read endpoints and parameters is forwarded (this is not an open TMDB proxy); answers are cached in memory
// so many browsers / page views cost one TMDB request.
const TMDB_PATHS = [
    /^\/discover\/(movie|tv)$/,
    /^\/trending\/(movie|tv|all)\/(day|week)$/,
    /^\/(movie|tv)\/(upcoming|popular|top_rated|now_playing|on_the_air|airing_today)$/,
    /^\/(movie|tv)\/\d+$/,
    /^\/(movie|tv)\/\d+\/(release_dates|content_ratings|videos|credits|images|similar|recommendations|external_ids|watch\/providers)$/,
    /^\/person\/\d+$/,
    /^\/search\/(person|movie|tv|multi)$/,
    /^\/genre\/(movie|tv)\/list$/,
];
const TMDB_PARAMS = new Set([
    "language", "page", "sort_by", "include_adult", "include_video", "region", "query", "with_companies", "with_genres", "with_keywords",
    "with_original_language", "with_release_type", "append_to_response", "include_image_language", "include_video_language", "watch_region",
    "with_watch_providers", "year", "primary_release_year", "first_air_date_year", "vote_count.gte", "vote_average.gte",
    "primary_release_date.gte", "primary_release_date.lte", "release_date.gte", "release_date.lte", "first_air_date.gte", "first_air_date.lte", "air_date.gte", "air_date.lte",
]);
const TMDB_APPEND = new Set(["credits", "videos", "external_ids", "combined_credits", "images", "release_dates", "content_ratings", "recommendations", "similar"]);
const _tmdbCache = new Map(); // key → { at, ttl, value }
const _tmdbInflight = new Map(); // key → Promise
const TMDB_CACHE_MAX = 600;

async function getTmdbProxy(req, res) {
    const path = String(req.query.path || "");
    if (!TMDB_PATHS.some((re) => re.test(path))) return res.status(400).json({ error: "This TMDB endpoint is not available through the server.", code: "TMDB_PATH_NOT_ALLOWED" });
    if (!isTmdbConfigured()) return res.status(503).json({ error: "TMDB is not set up on the server — add a key in Settings → Metadata.", code: "TMDB_NOT_CONFIGURED" });

    const params = {};
    for (const [k, v] of Object.entries(req.query)) {
        if (k === "path" || !TMDB_PARAMS.has(k)) continue; // api_key and everything unknown is dropped
        const val = String(Array.isArray(v) ? v[0] : v).replace(/[\u0000-\u001f]/g, "").slice(0, 200);
        if (k === "append_to_response") {
            const keep = val.split(",").map((x) => x.trim()).filter((x) => TMDB_APPEND.has(x));
            if (keep.length) params[k] = keep.join(",");
        } else if (val !== "") params[k] = val;
    }
    const key = path + "?" + Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join("&");
    const ttl = /^\/(discover|trending)|\/(upcoming|popular|top_rated|now_playing|on_the_air|airing_today)$/.test(path) ? 30 * 60 * 1000 : 6 * 60 * 60 * 1000;

    const hit = _tmdbCache.get(key);
    if (hit && Date.now() - hit.at < hit.ttl) return res.set("Cache-Control", "private, max-age=300").json(hit.value);
    try {
        let work = _tmdbInflight.get(key);
        if (!work) {
            work = tmdbFetch(path, params).finally(() => _tmdbInflight.delete(key));
            _tmdbInflight.set(key, work);
        }
        const value = await work;
        if (_tmdbCache.size >= TMDB_CACHE_MAX) _tmdbCache.delete(_tmdbCache.keys().next().value);
        _tmdbCache.set(key, { at: Date.now(), ttl, value });
        return res.set("Cache-Control", "private, max-age=300").json(value);
    } catch (err) {
        const status = /404/.test(err.message) ? 404 : 502;
        console.error("[Metadata] tmdb proxy", path, "→", err.message);
        return res.status(status).json({ error: status === 404 ? "Not found on TMDB" : "TMDB request failed", code: "TMDB_REQUEST_FAILED" });
    }
}

module.exports = { getOne, refreshOne, refreshAll, parseDebug, getAllEnriched, getSeasonLazy, getTmdbItem, getTmdbProxy };
