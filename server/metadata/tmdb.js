"use strict";

const TMDB_BASE = String(process.env.TMDB_BASE_URL || "https://api.themoviedb.org/3").replace(/\/+$/, ""); // TMDB_BASE_URL: only for tests / a corporate proxy
const IMAGE_BASE = "https://image.tmdb.org/t/p";
const POSTER_SIZE = "w500";
const BACKDROP_SIZE = "w1280";
const STILL_SIZE = "w300";

// ─── TMDB Authentication ──────────────────────────────────────────────────────
//
// TMDB supports two auth methods:
//   v3 API key  → ?api_key=<32-char-hex>        (old, still valid)
//   v4 Bearer   → Authorization: Bearer <JWT>   (new preferred method)
//
// Auto-detect which one is configured:
//   TMDB_READ_ACCESS_TOKEN in .env → Bearer (preferred, takes priority)
//   TMDB_API_KEY in .env           → v3 api_key param (fallback)
//
// COMMON BUG: pasting a v4 JWT into TMDB_API_KEY → every request returns 401
// because v4 tokens cannot be passed as a URL param. Use TMDB_READ_ACCESS_TOKEN.

function getAuth() {
    const bearerToken = process.env.TMDB_READ_ACCESS_TOKEN;
    const apiKey = process.env.TMDB_API_KEY;

    if (!bearerToken && !apiKey) {
        throw new Error("No TMDB credentials found.\n" + "  Set TMDB_READ_ACCESS_TOKEN (long JWT, preferred) OR\n" + "  Set TMDB_API_KEY (32-char hex, legacy) in your .env file.");
    }
    return bearerToken ? { type: "bearer", token: bearerToken } : { type: "apikey", token: apiKey };
}

// ─── Rate limiter ─────────────────────────────────────────────────────────────
// SPEED FIX: this was capped at 38 requests per 10 SECONDS (~3.8 req/sec) —
// a leftover from TMDB's old v3-era "40 requests / 10 seconds" policy. With
// ~3-4 TMDB calls per title (base + release_dates/content_ratings + up to 2
// review pages), 1000 titles = ~3500-4000 calls. At 3.8/sec that's
// 900-1050 SECONDS (15-17 minutes) just waiting in the rate-limit queue —
// this alone was the entire "too slow" problem, and it's also why
// production_companies looked permanently null for later titles: their
// /company/{id} calls were sitting in that same backed-up queue and simply
// hadn't gotten a turn yet, not actually failing.
//
// TMDB's modern real-world ceiling is far higher than the old 40/10s policy
// — effectively no hard cap with a valid key, ~50 req/sec is a commonly
// used safe target. Defaulting to that; override via env if you're hitting
// 429s on your specific key/plan, or want to push it higher.
//   TMDB_RATE_LIMIT      — max requests per window (default 45)
//   TMDB_RATE_WINDOW_MS  — window length in ms (default 1000 = 1 second)
// 45 req/sec ≈ 2700 req/min — at ~3-4 calls/title that's roughly 700-900
// titles/min on a cold cache, and much faster once production companies
// start hitting their cross-title cache.
const RATE_LIMIT = parseInt(process.env.TMDB_RATE_LIMIT || "45", 10);
const RATE_WINDOW = parseInt(process.env.TMDB_RATE_WINDOW_MS || "1000", 10);
let requestsInWindow = 0;
let windowStart = Date.now();
let _rateMutex = Promise.resolve();

function rateLimit() {
    _rateMutex = _rateMutex.then(async () => {
        const now = Date.now();
        if (now - windowStart > RATE_WINDOW) {
            requestsInWindow = 0;
            windowStart = now;
        }
        if (requestsInWindow >= RATE_LIMIT) {
            const wait = RATE_WINDOW - (Date.now() - windowStart) + 50;
            await new Promise((r) => setTimeout(r, wait));
            requestsInWindow = 0;
            windowStart = Date.now();
        }
        requestsInWindow++;
    });
    return _rateMutex;
}

// ─── Core fetch ───────────────────────────────────────────────────────────────

async function tmdbFetch(endpoint, params = {}, retries = 3) {
    const auth = getAuth();
    await rateLimit();

    const url = new URL(`${TMDB_BASE}${endpoint}`);
    url.searchParams.set("language", process.env.TMDB_LANGUAGE || "en-US");

    if (auth.type === "apikey") {
        url.searchParams.set("api_key", auth.token);
    }

    for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    }

    const headers = { "Content-Type": "application/json" };
    if (auth.type === "bearer") {
        headers["Authorization"] = `Bearer ${auth.token}`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    let res;

    try {
        res = await fetch(url.toString(), { signal: controller.signal, headers });
    } catch (err) {
        if (retries > 0) {
            console.warn(`[TMDB] fetch error ${endpoint}: ${err.message} — retrying (${retries} left)`);
            await new Promise((r) => setTimeout(r, 1500));
            return tmdbFetch(endpoint, params, retries - 1);
        }
        throw err.name === "AbortError" ? new Error(`TMDB request timed out: ${endpoint}`) : err;
    } finally {
        clearTimeout(timer);
    }

    if (!res.ok) {
        if (res.status === 401) {
            const body = await res.text().catch(() => "");
            // Give a clear actionable error message
            const isLikelyJWT = auth.type === "apikey" && auth.token && auth.token.length > 50;
            throw new Error(
                `TMDB 401 Unauthorized (${endpoint}).\n` +
                    (isLikelyJWT ? "  Your TMDB_API_KEY looks like a v4 JWT. Move it to TMDB_READ_ACCESS_TOKEN instead.\n" : `  Auth type in use: ${auth.type}\n`) +
                    `  Response: ${body.slice(0, 150)}`,
            );
        }
        if (res.status === 429 && retries > 0) {
            console.warn(`[TMDB] 429 rate limit ${endpoint} — retrying (${retries} left)`);
            await new Promise((r) => setTimeout(r, 3000));
            return tmdbFetch(endpoint, params, retries - 1);
        }
        if (res.status >= 500 && retries > 0) {
            console.warn(`[TMDB] ${res.status} server error ${endpoint} — retrying (${retries} left)`);
            await new Promise((r) => setTimeout(r, 2000));
            return tmdbFetch(endpoint, params, retries - 1);
        }
        if (res.status === 404) {
            return { results: [], total_results: 0 };
        }
        const body = await res.text().catch(() => "");
        throw new Error(`TMDB ${res.status} ${endpoint}: ${body.slice(0, 120)}`);
    }

    return res.json();
}

// ─── Image URL helper ─────────────────────────────────────────────────────────

function imgUrl(size, filePath) {
    if (!filePath) return null;
    return `${IMAGE_BASE}/${size}${filePath}`;
}

// ─── Title similarity scoring ─────────────────────────────────────────────────

function normalizeForScore(str) {
    return (str || "")
        .toLowerCase()
        .replace(/[._\-:]/g, " ")
        .replace(/[^a-z0-9\s]/g, "")
        .replace(/\b(the|a|an)\b/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

function titleScore(queryTitle, resultTitle) {
    const q = normalizeForScore(queryTitle);
    const r = normalizeForScore(resultTitle);
    if (!q || !r) return 0;
    if (q === r) return 1;
    const qWords = new Set(q.split(" ").filter(Boolean));
    const rWords = new Set(r.split(" ").filter(Boolean));
    let matches = 0;
    for (const w of qWords) if (rWords.has(w)) matches++;
    return matches / Math.max(qWords.size, rWords.size);
}

function pickBestResult(results, queryTitle, year, dateField) {
    if (!results || !results.length) return null;

    function bestByScore(pool) {
        let best = pool[0];
        let bestScore = titleScore(queryTitle, pool[0].title || pool[0].name || "");
        for (const r of pool.slice(1)) {
            const s = titleScore(queryTitle, r.title || r.name || "");
            if (s > bestScore) {
                bestScore = s;
                best = r;
            }
        }
        return best;
    }

    if (!year) return bestByScore(results);

    const exact = results.filter((r) => (r[dateField] || "").startsWith(String(year)));
    if (exact.length) return bestByScore(exact);

    const fuzzy = results.filter((r) => {
        const y = parseInt((r[dateField] || "").slice(0, 4), 10);
        return !isNaN(y) && Math.abs(y - year) <= 1;
    });
    if (fuzzy.length) return bestByScore(fuzzy);

    return bestByScore(results);
}

const LOGO_SIZE = "w185";

// ─── New helper functions (reviews, OMDB, etc.) ───────────────────────────────
//
// CLEANUP: fetchContentRating() and fetchKeywords() were removed here.
// They each cost one extra TMDB request PER TITLE (2 extra calls x every
// movie/show in your library) and fed `contentRating` / `keywords` fields
// that are never read by MediaDetails.jsx, CastAndCrew.jsx, Reviews.jsx,
// SimilarMedia.jsx, or DashMedia.jsx — confirmed by grep across all of them.
// Removing them cuts TMDB traffic and speeds up first-time scans/refreshes.
//
// v18 NOTE: keywords is reintroduced below via the metadata-upgrade patch
// layer near the bottom of this file — the frontend now has a planned use
// for it, so it's no longer dead weight. This block/comment is left as-is
// for history; the new fetch path is separate and additive.

// Silent fetch — returns null on error (for optional enrichment calls)
async function tmdbFetchSafe(endpoint, params = {}) {
    try {
        return await tmdbFetch(endpoint, params);
    } catch {
        return null;
    }
}

// Collect review IDs only — frontend queries /api/review/:id for full data.
// SPEED FIX: page 2+ is only requested when page 1 itself says there's more
// (total_pages > 1), so titles with a single page of reviews cost ONE call.
//
// ALL REVIEWS FIX: this used to keep only the first 10 ids (page 1 + page 2,
// then .slice(0, 10)), so a title with 60 reviews stored 10. It now walks every
// page TMDB reports (20 reviews per page), up to TMDB_REVIEW_MAX_PAGES
// (default 10 → 200 reviews per title), and stores ALL of the ids in metadata.
// Pages 2+ are fetched in parallel — the shared TMDB rate limiter still paces them.
const REVIEW_MAX_PAGES = Math.max(1, parseInt(process.env.TMDB_REVIEW_MAX_PAGES || "10", 10));

async function fetchReviews(endpoint) {
    const p1 = await tmdbFetchSafe(`${endpoint}/reviews`, { page: 1 });
    if (!p1) return [];
    const ids = (p1.results ?? []).map((r) => r.id);
    const totalPages = Math.min(p1.total_pages ?? 1, REVIEW_MAX_PAGES);
    if (totalPages > 1) {
        const rest = await Promise.all(Array.from({ length: totalPages - 1 }, (_, i) => tmdbFetchSafe(`${endpoint}/reviews`, { page: i + 2 })));
        for (const page of rest) for (const r of page?.results ?? []) ids.push(r.id);
    }
    return [...new Set(ids)];
}

// true when a TMDB key / token is available RIGHT NOW (re-read from process.env on every call, so a key saved in Settings counts at once)
const isTmdbConfigured = () => !!(String(process.env.TMDB_READ_ACCESS_TOKEN || "").trim() || String(process.env.TMDB_API_KEY || "").trim());

// Every TMDB review of one title, shaped for reviewStore.importReviews:
//   [{ externalId, author, avatar, rating (0–10 | null), content, createdAt, updatedAt }]
// null = TMDB could not be reached or no key is set — NOT "no reviews" — so the caller simply tries again on the next sweep.
async function fetchReviewsFull(kind, tmdbId) {
    if (!isTmdbConfigured()) return null;
    const endpoint = kind === "movie" ? `/movie/${tmdbId}` : `/tv/${tmdbId}`;
    const p1 = await tmdbFetchSafe(`${endpoint}/reviews`, { page: 1 });
    if (!p1) return null;
    const rows = [...(p1.results ?? [])];
    const totalPages = Math.min(p1.total_pages ?? 1, REVIEW_MAX_PAGES);
    if (totalPages > 1) {
        const rest = await Promise.all(Array.from({ length: totalPages - 1 }, (_, i) => tmdbFetchSafe(`${endpoint}/reviews`, { page: i + 2 })));
        for (const page of rest) {
            if (!page) return null; // a page failed → do not import a partial list as if it were complete
            rows.push(...(page.results ?? []));
        }
    }
    const seen = new Set();
    const out = [];
    for (const r of rows) {
        if (!r?.id || seen.has(r.id)) continue;
        seen.add(r.id);
        const d = r.author_details || {};
        const rating = d.rating != null && Number.isFinite(Number(d.rating)) ? Number(d.rating) : null;
        let avatar = d.avatar_path ? String(d.avatar_path) : null;
        if (avatar) avatar = avatar.startsWith("/http") ? avatar.slice(1) : imgUrl("w185", avatar); // TMDB stores gravatar links as "/https://…"
        out.push({
            externalId: r.id,
            author: r.author || d.username || "TMDB user",
            avatar,
            rating,
            content: String(r.content || ""),
            createdAt: r.created_at || null,
            updatedAt: r.updated_at || r.created_at || null,
        });
    }
    return out;
}

// The title's own logo image (transparent PNG) for the Home cards. Returns the URL, or null when TMDB has none.
// THROWS when TMDB cannot be reached / no key, so the caller does not remember "no logo" by mistake.
async function fetchTitleLogo(kind, tmdbId) {
    if (!isTmdbConfigured()) throw new Error("TMDB is not configured");
    const data = await tmdbFetch(`/${kind === "movie" ? "movie" : "tv"}/${tmdbId}/images`, { include_image_language: "en,null" });
    const logos = (data?.logos || []).filter((l) => l?.file_path && (l.iso_639_1 === "en" || !l.iso_639_1));
    if (!logos.length) return null;
    logos.sort((a, b) => (b.vote_average || 0) - (a.vote_average || 0) || (b.width || 0) - (a.width || 0));
    return imgUrl("w500", logos[0].file_path);
}

// Public wrapper — re-reads the CURRENT review ids of one title straight from TMDB
// (no other enrichment calls). Used to pick up reviews posted after the title was
// first enriched, without redoing the whole metadata fetch.
//   mediaType: "movie" | anything else → tv (series + anime)
async function fetchReviewIds(mediaType, tmdbId) {
    return fetchReviews(mediaType === "movie" ? `/movie/${tmdbId}` : `/tv/${tmdbId}`);
}

// ─── OMDb layer ───────────────────────────────────────────────────────────────
// One shared request helper for every OMDb call (title ratings, season lists, episode votes).
// Statuses:  "ok" | "invalid" (OMDb answered, nothing usable: not found / N/A) |
//            "limit" (daily quota hit or local budget used up) | "error" (timeout / network / HTTP error / no key)
// A "limit" pauses ALL OMDb traffic for OMDB_LIMIT_PAUSE_MIN minutes (default 60) so one exhausted key
// does not turn into hundreds of failing requests. OMDB_DAILY_BUDGET (default 900, free key allows 1000)
// is a local per-UTC-day request cap that stops traffic before OMDb itself starts refusing.
const OMDB_BASE = "https://www.omdbapi.com/";
const OMDB_TIMEOUT_MS = Math.max(1000, parseInt(process.env.OMDB_TIMEOUT_MS || "15000", 10));
const OMDB_DAILY_BUDGET = Math.max(1, parseInt(process.env.OMDB_DAILY_BUDGET || "900", 10));
const OMDB_LIMIT_PAUSE_MS = Math.max(1, parseInt(process.env.OMDB_LIMIT_PAUSE_MIN || "60", 10)) * 60_000;
let _omdbErrors = 0;
let _omdbBlockedUntil = 0;
let _omdbDay = "";
let _omdbUsed = 0;

function isOmdbConfigured() {
    return Boolean(process.env.OMDB_API_KEY);
}

// true while OMDb must not be called (limit hit / budget spent). Cheap, sync — callers use it to skip queueing work.
function isOmdbPaused() {
    return Date.now() < _omdbBlockedUntil;
}

function _omdbBudgetLeft() {
    const day = new Date().toISOString().slice(0, 10);
    if (day !== _omdbDay) {
        _omdbDay = day;
        _omdbUsed = 0;
    }
    return _omdbUsed < OMDB_DAILY_BUDGET;
}

// params: plain object of OMDb query params (apikey is added here). Never throws.
// → { status, data }   data only present when status === "ok" | "invalid"
async function omdbRequest(params) {
    const omdbKey = process.env.OMDB_API_KEY;
    if (!omdbKey) return { status: "error" };
    if (isOmdbPaused()) return { status: "limit" };
    if (!_omdbBudgetLeft()) {
        // Spent for today — resume after the next UTC midnight (or the pause window, whichever is shorter is irrelevant: budget resets by day).
        _omdbBlockedUntil = Date.now() + OMDB_LIMIT_PAUSE_MS;
        console.warn(`[OMDb] local daily budget (${OMDB_DAILY_BUDGET}) used up — pausing OMDb requests`);
        return { status: "limit" };
    }
    _omdbUsed++;

    const url = new URL(OMDB_BASE);
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    url.searchParams.set("apikey", omdbKey);

    // One retry for transient failures (timeout / network / 5xx) — OMDb is occasionally slow.
    for (let attempt = 0; attempt < 2; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), OMDB_TIMEOUT_MS);
        try {
            const res = await fetch(url.toString(), { signal: controller.signal });
            let d = null;
            try {
                d = await res.json();
            } catch {
                /* not JSON */
            }
            const errText = String((d && d.Error) || "");
            if (/limit/i.test(errText) || res.status === 429) {
                _omdbBlockedUntil = Date.now() + OMDB_LIMIT_PAUSE_MS;
                console.warn(`[OMDb] request limit reached — pausing OMDb requests for ${Math.round(OMDB_LIMIT_PAUSE_MS / 60000)} min`);
                return { status: "limit" };
            }
            if (!res.ok || !d || typeof d !== "object") {
                if (_omdbErrors++ < 10) console.warn(`[OMDb] HTTP ${res.status} ${errText}`.trim());
                if (res.status >= 500 && attempt === 0) {
                    await new Promise((r) => setTimeout(r, 700));
                    continue;
                }
                return { status: "error" };
            }
            if (d.Response === "False") return { status: "invalid", data: d };
            return { status: "ok", data: d };
        } catch (err) {
            if (_omdbErrors++ < 10) console.warn(`[OMDb] request failed: ${err.name === "AbortError" ? "timeout" : err.message}`);
            if (attempt === 0) {
                await new Promise((r) => setTimeout(r, 700));
                continue;
            }
            return { status: "error" }; // timeout / network
        } finally {
            clearTimeout(timer);
        }
    }
    return { status: "error" };
}

// Strict parsers — anything that is not a real value becomes null (never 0, never NaN, never "N/A").
// OMDb ratings are 1.0–10.0; 0 / negative / >10 / "N/A" are rejected.
function parseImdbRating(v) {
    if (typeof v !== "string" && typeof v !== "number") return null;
    const s = String(v).trim();
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    const n = parseFloat(s);
    if (!Number.isFinite(n) || n <= 0 || n > 10) return null;
    return Math.round(n * 10) / 10;
}

// Votes come as "2,701,947" → "2701947" (string, same shape the frontend already parses). "N/A" / junk → null.
function parseImdbVotes(v) {
    if (typeof v !== "string" && typeof v !== "number") return null;
    const s = String(v).replace(/,/g, "").trim();
    if (!/^\d+$/.test(s) || /^0+$/.test(s)) return null;
    return s.replace(/^0+(?=\d)/, "");
}

// Title-level IMDb/RT/Metascore via OMDb (optional — needs OMDB_API_KEY in .env).
// Returned fields are null when OMDb had no usable value. `status` tells callers whether OMDb actually answered —
// metadataStore uses it so a failed call never overwrites a previously cached valid rating.
async function fetchOmdbRatings(imdbId) {
    if (!imdbId) return { status: "invalid" };
    const r = await omdbRequest({ i: imdbId });
    if (r.status !== "ok") return { status: r.status };
    const d = r.data;
    const rt = (Array.isArray(d.Ratings) ? d.Ratings : []).find((x) => x && x.Source === "Rotten Tomatoes");
    const ms = parseInt(d.Metascore, 10);
    return {
        status: "ok",
        imdbRating: parseImdbRating(d.imdbRating),
        imdbVotes: parseImdbVotes(d.imdbVotes),
        rottenTomatoes: rt?.Value && rt.Value !== "N/A" ? rt.Value : null,
        metascore: Number.isFinite(ms) ? ms : null,
    };
}

// One season of a series → [{ episode, rating, imdbId }]. Matching key is the EPISODE NUMBER OMDb reports
// (never the title). OMDb's season list carries imdbRating + imdbID per episode but NOT votes — see fetchOmdbEpisodeVotes.
// status "invalid" = OMDb has no such series/season (cacheable as "nothing here"); "error"/"limit" = try again later.
async function fetchOmdbSeason(seriesImdbId, seasonNumber) {
    if (!seriesImdbId || !Number.isInteger(seasonNumber) || seasonNumber < 0) return { status: "invalid", episodes: [] };
    const r = await omdbRequest({ i: seriesImdbId, Season: seasonNumber });
    if (r.status !== "ok") return { status: r.status, episodes: [] };
    const list = Array.isArray(r.data.Episodes) ? r.data.Episodes : null;
    if (!list) return { status: "invalid", episodes: [] };
    // Guard against OMDb answering for a different season than asked.
    if (r.data.Season != null && parseInt(r.data.Season, 10) !== seasonNumber) return { status: "invalid", episodes: [] };
    const seen = new Set();
    const episodes = [];
    for (const e of list) {
        const num = parseInt(e?.Episode, 10);
        if (!Number.isInteger(num) || num < 0 || seen.has(num)) continue; // unusable or duplicate episode number
        seen.add(num);
        episodes.push({ episode: num, rating: parseImdbRating(e.imdbRating), imdbId: /^tt\d+$/.test(e.imdbID || "") ? e.imdbID : null });
    }
    return { status: "ok", episodes };
}

// Votes (and a fallback rating) for ONE episode by its own imdbID. The response is checked against the requested
// series / season / episode so a wrong answer can never be attached to the wrong cell.
async function fetchOmdbEpisodeVotes(episodeImdbId, expect = {}) {
    if (!/^tt\d+$/.test(episodeImdbId || "")) return { status: "invalid" };
    const r = await omdbRequest({ i: episodeImdbId });
    if (r.status !== "ok") return { status: r.status };
    const d = r.data;
    if (expect.seriesImdbId && d.seriesID && d.seriesID !== expect.seriesImdbId) return { status: "invalid" };
    if (expect.season != null && d.Season != null && parseInt(d.Season, 10) !== expect.season) return { status: "invalid" };
    if (expect.episode != null && d.Episode != null && parseInt(d.Episode, 10) !== expect.episode) return { status: "invalid" };
    return { status: "ok", rating: parseImdbRating(d.imdbRating), imdbVotes: parseImdbVotes(d.imdbVotes) };
}

// NULL FIX: TMDB sometimes sends null/empty for name, character, job,
// department on individual credit entries (guest/uncredited/combined-credit
// rows). Previously these passed straight through as `null`, which the
// frontend then rendered literally as the text "null" in the cast/crew UI.
// Every string field below now falls back to a safe display value instead.
function safeStr(val, fallback) {
    return typeof val === "string" && val.trim() ? val.trim() : fallback;
}

// Cast with tmdbPersonId (for future /person/:id lookups)
function shapeCast(castArr, limit = 15) {
    return (castArr || [])
        .filter((c) => c && safeStr(c.name, null)) // drop entries with no usable name at all
        .slice(0, limit)
        .map((c) => ({
            tmdbPersonId: c.id,
            name: safeStr(c.name, "Unknown"),
            character: safeStr(c.character, "Unknown Role"),
            order: c.order ?? null,
            photo: imgUrl("w185", c.profile_path),
        }));
}

// Key crew — expanded (v18) from the original director/writer/DP/composer-only
// set to also cover producing, editing, and design roles (metadata upgrade
// plan, "expanded crew" feature). Purely additive: existing job names kept,
// new ones appended. Limit raised 10 → 15 to give the wider role set room
// without starving out directors/writers.
function shapeCrew(crewArr) {
    const KEEP = new Set([
        "Director",
        "Screenplay",
        "Writer",
        "Story",
        "Producer",
        "Executive Producer",
        "Editor",
        "Director of Photography",
        "Original Music Composer",
        "Production Designer",
        "Costume Designer",
        "Casting",
    ]);
    return (crewArr || [])
        .filter((c) => c && KEEP.has(c.job) && safeStr(c.name, null))
        .slice(0, 15)
        .map((c) => ({
            tmdbPersonId: c.id,
            name: safeStr(c.name, "Unknown"),
            job: safeStr(c.job, "Unknown Role"),
            department: safeStr(c.department, "Unknown"),
            photo: imgUrl("w185", c.profile_path),
        }));
}

// ─── Production companies ──────────────────────────────────────────────────────
// ADDED. `data.production_companies` on the base /movie or /tv response only
// gives {id, name, logo_path, origin_country} — no description, no
// headquarters, no homepage, no parent company. Those live on a SEPARATE
// per-company endpoint: GET /company/{id}.
//
// Cached per company id, not per title — the same studio (Some Studio,
// Warner Bros, Toei Animation, etc.) shows up across many titles in your
// library, and a company's own details barely ever change. First movie that
// references "Some Studio" pays for the call; every other title that also
// has Some Studio attached reuses the cached result for free.
//
// FIX: only a SUCCESSFUL fetch gets cached permanently now. Previously the
// in-flight promise itself was cached immediately — if that first fetch
// failed (timeout/rate-limit/etc, easy to hit during a big first scan with
// lots of companies), the cached result was a resolved `null` FOREVER, with
// no retry ever happening again for that company. That's exactly why
// description/parentCompany were stuck null — those two fields have no
// fallback to the base list data (unlike name/logo/originCountry, which do),
// so a permanently-poisoned cache entry showed up as "always null" for them
// specifically. A separate in-flight map still dedupes concurrent requests
// for the same company without permanently caching a failure.
const _companyDetailsCache = new Map(); // companyId -> resolved data, ONLY on success
const _companyDetailsInFlight = new Map(); // companyId -> pending promise, cleared once settled

function _fetchCompanyDetails(companyId) {
    if (_companyDetailsCache.has(companyId)) return Promise.resolve(_companyDetailsCache.get(companyId));
    if (_companyDetailsInFlight.has(companyId)) return _companyDetailsInFlight.get(companyId);

    const promise = tmdbFetchSafe(`/company/${companyId}`).then((data) => {
        _companyDetailsInFlight.delete(companyId);
        if (data) _companyDetailsCache.set(companyId, data); // only cache real success
        return data;
    });
    _companyDetailsInFlight.set(companyId, promise);
    return promise;
}

// De-dupes overlapping fields between the base list entry and the detail
// fetch (both can carry `name`/`origin_country`) — each ends up as exactly
// ONE key in the output, detail-fetch value preferred when present, base
// list value as fallback. No duplicate/near-duplicate keys shipped.
async function shapeProductionCompanies(companiesArr) {
    if (!companiesArr || !companiesArr.length) return [];
    return Promise.all(
        companiesArr.map(async (c) => {
            const details = await _fetchCompanyDetails(c.id);
            const parent = details?.parent_company;
            return {
                tmdbCompanyId: c.id,
                name: details?.name || c.name,
                logo: imgUrl(LOGO_SIZE, details?.logo_path || c.logo_path),
                originCountry: details?.origin_country || c.origin_country || null,
                description: details?.description || null,
                headquarters: details?.headquarters || null,
                homepage: details?.homepage || null,
                parentCompany: parent
                    ? {
                          tmdbCompanyId: parent.id,
                          name: parent.name,
                          logo: imgUrl(LOGO_SIZE, parent.logo_path),
                      }
                    : null,
            };
        }),
    );
}

// ─── Movie endpoints ──────────────────────────────────────────────────────────

async function searchMovie(title, year = null) {
    console.log(`[TMDB] searchMovie: "${title}" year=${year ?? "any"}`);
    const data = await tmdbFetch("/search/movie", { query: title, year: year || undefined, page: 1 });
    const results = (data.results || []).slice(0, 10);
    if (!results.length) {
        console.log(`[TMDB] searchMovie: no results for "${title}"`);
        return null;
    }
    const hit = pickBestResult(results, title, year, "release_date");
    console.log(`[TMDB] searchMovie: → "${hit.title}" (${hit.release_date?.slice(0, 4) ?? "?"}) id=${hit.id}`);
    return hit;
}

async function getMovieDetails(tmdbId) {
    const data = await tmdbFetch(`/movie/${tmdbId}`, { append_to_response: "credits,videos,external_ids" });

    const imdbId = data.external_ids?.imdb_id ?? null;

    // SPEED FIX: these three don't depend on each other at all — reviews and
    // production companies only need `data` (already have it), OMDB only
    // needs imdbId (already have it). They were being awaited one at a time
    // before, which just stacks up latency for no reason. Fire all three at
    // once instead.
    const [reviews, omdbRatings, production_companies] = await Promise.all([fetchReviews(`/movie/${tmdbId}`), fetchOmdbRatings(imdbId), shapeProductionCompanies(data.production_companies)]);

    const allVideos = (data.videos?.results || []).filter((v) => v.site === "YouTube");
    const trailer = allVideos.find((v) => v.type === "Trailer")?.key || null;
    const videos = allVideos
        .filter((v) => ["Trailer", "Teaser", "Clip", "Featurette"].includes(v.type))
        .slice(0, 5)
        .map((v) => ({ type: v.type, key: v.key, name: v.name }));

    return {
        // ── Existing fields (unchanged) ──
        tmdbId: data.id,
        type: "movie",
        title: data.title,
        originalTitle: data.original_title || null,
        releaseDate: data.release_date || null,
        year: data.release_date ? parseInt(data.release_date.slice(0, 4), 10) : null,
        overview: data.overview || null,
        rating: data.vote_average ? Math.round(data.vote_average * 10) / 10 : null,
        votes: data.vote_count || 0,
        runtime: data.runtime || null,
        genres: (data.genres || []).map((g) => g.name),
        poster: imgUrl(POSTER_SIZE, data.poster_path),
        backdrop: imgUrl(BACKDROP_SIZE, data.backdrop_path),
        trailer, // back-compat: still single key string
        tagline: data.tagline || null,
        status: data.status || null,
        language: data.original_language || null,
        // ── Upgraded cast (added tmdbPersonId + order) ──
        cast: shapeCast(data.credits?.cast, 15),
        // ── Confirmed-used enrichment ──
        imdbId,
        ratings: {
            tmdb: data.vote_average ? Math.round(data.vote_average * 10) / 10 : null,
            tmdbVotes: data.vote_count || 0,
            imdb: omdbRatings.imdbRating ?? null,
            imdbVotes: omdbRatings.imdbVotes ?? null,
            rottenTomatoes: omdbRatings.rottenTomatoes ?? null,
            metascore: omdbRatings.metascore ?? null,
        },
        crew: shapeCrew(data.credits?.crew),
        videos,
        reviews,
        // ── UPDATED: was `studios` (name-only strings), now `production_companies`
        // (full objects: name, logo, description, headquarters, homepage,
        // parentCompany) — see shapeProductionCompanies() above.
        production_companies,
        // NOTE: popularity, budget, revenue, collection, spokenLanguages,
        // contentRating, keywords were removed here — confirmed unused by
        // every frontend file that reads this object.
        // v18: budget, collection, spokenLanguages, keywords are back — see
        // the metadata-upgrade patch layer near the bottom of this file.
    };
}

// ─── TV / Series endpoints ────────────────────────────────────────────────────

async function searchTV(title, year = null) {
    console.log(`[TMDB] searchTV: "${title}" year=${year ?? "any"}`);
    const data = await tmdbFetch("/search/tv", { query: title, first_air_date_year: year || undefined });
    const results = (data.results || []).slice(0, 10);
    if (!results.length) {
        console.log(`[TMDB] searchTV: no results for "${title}"`);
        return null;
    }
    const hit = pickBestResult(results, title, year, "first_air_date");
    console.log(`[TMDB] searchTV: → "${hit.name}" (${hit.first_air_date?.slice(0, 4) ?? "?"}) id=${hit.id}`);
    return hit;
}

async function getTVDetails(tmdbId) {
    const data = await tmdbFetch(`/tv/${tmdbId}`, { append_to_response: "credits,videos,external_ids" });

    const imdbId = data.external_ids?.imdb_id ?? null;

    // SPEED FIX: same as getMovieDetails — these three are independent,
    // fire them together instead of one at a time.
    const [reviews, omdbRatings, production_companies] = await Promise.all([fetchReviews(`/tv/${tmdbId}`), fetchOmdbRatings(imdbId), shapeProductionCompanies(data.production_companies)]);

    const allVideos = (data.videos?.results || []).filter((v) => v.site === "YouTube");
    const trailer = allVideos.find((v) => v.type === "Trailer")?.key || null;
    const videos = allVideos
        .filter((v) => ["Trailer", "Teaser", "Clip"].includes(v.type))
        .slice(0, 5)
        .map((v) => ({ type: v.type, key: v.key, name: v.name }));

    return {
        // ── Existing fields (unchanged) ──
        tmdbId: data.id,
        type: "series",
        title: data.name,
        originalTitle: data.original_name || null,
        firstAirDate: data.first_air_date || null,
        year: data.first_air_date ? parseInt(data.first_air_date.slice(0, 4), 10) : null,
        overview: data.overview || null,
        rating: data.vote_average ? Math.round(data.vote_average * 10) / 10 : null,
        votes: data.vote_count || 0,
        genres: (data.genres || []).map((g) => g.name),
        poster: imgUrl(POSTER_SIZE, data.poster_path),
        backdrop: imgUrl(BACKDROP_SIZE, data.backdrop_path),
        totalSeasons: data.number_of_seasons || null,
        totalEpisodes: data.number_of_episodes || null,
        status: data.status || null,
        trailer, // back-compat: single key string
        language: data.original_language || null,
        // ── Upgraded cast (added tmdbPersonId + order) ──
        cast: shapeCast(data.credits?.cast, 15),
        // ── Confirmed-used enrichment ──
        imdbId,
        ratings: {
            tmdb: data.vote_average ? Math.round(data.vote_average * 10) / 10 : null,
            tmdbVotes: data.vote_count || 0,
            imdb: omdbRatings.imdbRating ?? null,
            imdbVotes: omdbRatings.imdbVotes ?? null,
            rottenTomatoes: omdbRatings.rottenTomatoes ?? null,
            metascore: omdbRatings.metascore ?? null,
        },
        crew: shapeCrew(data.credits?.crew),
        videos,
        reviews,
        // ── UPDATED: was `studios` (name-only strings), now `production_companies`
        // (full objects: name, logo, description, headquarters, homepage,
        // parentCompany) — see shapeProductionCompanies() above. Anime goes
        // through this same function (see lookupMetadata), so covered too.
        production_companies,
        // NOTE: popularity, episodeRuntime, inProduction, lastAirDate,
        // nextEpisodeAirDate, networks, contentRating, keywords were removed
        // here — confirmed unused by every frontend file that reads this object.
        // v18: networks, lastAirDate/nextEpisode (as episodeSchedule),
        // spokenLanguages, keywords are back — see the metadata-upgrade patch
        // layer near the bottom of this file. Aggregate (all-season) credits
        // are also applied there, replacing cast/crew above when available.
    };
}

async function getSeasonDetails(tmdbId, seasonNumber) {
    const data = await tmdbFetch(`/tv/${tmdbId}/season/${seasonNumber}`);
    return {
        seasonNumber: data.season_number,
        name: data.name,
        overview: data.overview || null,
        poster: imgUrl(POSTER_SIZE, data.poster_path),
        airDate: data.air_date || null,
        episodeCount: (data.episodes || []).length,
        episodes: (data.episodes || []).map((ep) => ({
            episode: ep.episode_number,
            title: ep.name,
            overview: ep.overview || null,
            airDate: ep.air_date || null,
            runtime: ep.runtime || null,
            still: imgUrl(STILL_SIZE, ep.still_path),
            rating: ep.vote_average ? Math.round(ep.vote_average * 10) / 10 : null,
            // NOTE: tmdbEpisodeId, voteCount, guestStars were removed here —
            // confirmed unused (EpisodeRow in MediaDetails.jsx only reads
            // episode/title/overview/airDate/runtime/still/rating).
        })),
    };
}

// ─── Anime endpoints ──────────────────────────────────────────────────────────

async function searchAnime(title, year = null) {
    console.log(`[TMDB] searchAnime: "${title}" year=${year ?? "any"}`);
    const tv = await tmdbFetch("/search/tv", { query: title, first_air_date_year: year || undefined });
    const tvResults = (tv.results || []).slice(0, 10);
    const tvAnimated = tvResults.filter((r) => r.genre_ids?.includes(16));
    const tvHit = pickBestResult(tvAnimated.length ? tvAnimated : tvResults, title, year, "first_air_date");
    if (tvHit) {
        console.log(`[TMDB] searchAnime: → TV "${tvHit.name}" id=${tvHit.id}`);
        return { ...tvHit, _searchType: "tv" };
    }

    const mv = await tmdbFetch("/search/movie", { query: title, year: year || undefined });
    const mvResults = (mv.results || []).slice(0, 10);
    if (!mvResults.length) return null;
    const mvAnimated = mvResults.filter((r) => r.genre_ids?.includes(16));
    const mvHit = pickBestResult(mvAnimated.length ? mvAnimated : mvResults, title, year, "release_date");
    if (mvHit) {
        console.log(`[TMDB] searchAnime: → Movie "${mvHit.title}" id=${mvHit.id}`);
        return { ...mvHit, _searchType: "movie" };
    }
    return null;
}

// ─── Multi-part title candidates ──────────────────────────────────────────────

function buildMovieTitleCandidates(title, part) {
    if (part == null) return [title];
    return [`${title} Chapter ${part}`, `${title} Part ${part}`, title];
}

// NOTE: `metadata.seasonDetails` (a single season's TMDB details attached to the series entry) was removed.
// It duplicated the per-season data that grouper.js already builds into `seasons`. getSeasonDetails() is
// unchanged — grouper.js and the lazy /api/metadata/tv/:id/season/:n endpoint still call it.

// ─── Candidate matching (v20) ─────────────────────────────────────────────────
// Replaces "take the best-scoring result no matter how bad" with a validated
// match. Everything here is search-side only; detail retrieval is untouched.
//
// CONSERVATIVE DEFAULTS — not calibrated on real mismatches yet. All can be
// overridden by env without a code change; tune once real examples exist.
//   TMDB_MATCH_ACCEPT     min final score to accept a result        (0.60)
//   TMDB_MATCH_HIGH       final score that stops further searching  (0.85)
//   TMDB_MATCH_GAP        top-2 gap below which a tie is "ambiguous"(0.05)
//   TMDB_MATCH_POP_RATIO  popularity ratio that breaks an exact tie (2)
//   TMDB_MAX_SEARCHES     max NEW search requests per lookupMetadata (8)
//
// final = similarity * sourceTrust + yearAdjustment
//   similarity : 1 = same normalised title (title OR original_title);
//                word overlap otherwise; "query is a subset of result"
//                (or vice versa) scores 0.6..0.84, never "high".
//   year       : same 0, ±1 -0.05, ±2-3 -0.15, further -0.35, unknown -0.05.
//                Never an automatic reject (remakes, regional dates, files
//                whose year is the episode year, not the first-air year).
function _envNum(name, def, min, max) {
    const v = parseFloat(process.env[name]);
    return Number.isFinite(v) && v >= min && v <= max ? v : def;
}
const MATCH_ACCEPT = _envNum("TMDB_MATCH_ACCEPT", 0.6, 0.3, 1);
const MATCH_HIGH = _envNum("TMDB_MATCH_HIGH", 0.85, 0.5, 1);
const MATCH_GAP = _envNum("TMDB_MATCH_GAP", 0.05, 0, 0.5);
const MATCH_POP_RATIO = _envNum("TMDB_MATCH_POP_RATIO", 2, 1, 100);
const MAX_SEARCHES = Math.floor(_envNum("TMDB_MAX_SEARCHES", 8, 1, 30));
const MIN_SIMILARITY = 0.5; // below this a result is never accepted
// Word-overlap ALONE (no exact / subtitle-prefix / possessive / alternate-title evidence) must
// cover this share of the longer title. Evidence: every overlap-only
// match at 2/3 ("Movie Title" → "Test Movie Title", 7 rows) was wrong, while the only legitimate
// overlap-only match ("…Sorcerers Stone" → "…Philosopher's Stone") scored 0.80. Very small
// evidence base (1 legitimate case) — tunable via env and to be re-checked on verified data.
const MIN_OVERLAP_ONLY = _envNum("TMDB_MIN_OVERLAP_ONLY", 0.75, 0.5, 1);
const CROSS_TYPE_MIN_SIMILARITY = 0.9; // series↔movie fallback must be near-exact
const MAX_QUERIES = 5; // distinct query strings per lookup
// A MOVIE file name with an explicit, plausible year must not be auto-matched to a
// release whose year differs by more than this many years (TMDB release dates vary
// by region/festival by 1-2 years; >3 is a different production). Series are exempt:
// the year in an episode file is often not the first-air year.
const _WEAK_EVIDENCE = new Set(["subtitle-prefix", "overlap", "suffix-variant", "possessive"]);
const MAX_MOVIE_YEAR_GAP = Math.floor(_envNum("TMDB_MAX_MOVIE_YEAR_GAP", 3, 0, 10));
const _plausibleYear = (y) => Number.isInteger(y) && y >= 1888 && y <= new Date().getFullYear() + 2;

// How much to trust a title produced by each parser strategy (see
// nameParser.buildTitleCandidates). Unknown sources get 0.8.
const SOURCE_TRUST = { primary: 1, "no-brackets": 1, "base-parser": 0.8, "no-trailing-year": 0.85, "full-title": 0.9 };

// Roman numerals treated as sequel numbers ONLY as the LAST word of a multi-word
// title ("Title Part II" == "Title Part 2", "Name II" == "Name 2").
// "i", "v" and "x" are deliberately excluded (pronoun / "V" / "Person X", "Place X").
const _ROMAN = { ii: "2", iii: "3", iv: "4", vi: "6", vii: "7", viii: "8", ix: "9" };

function _normUni(str) {
    const out = String(str || "")
        .toLowerCase()
        .replace(/['\u2018\u2019`]/g, "") // Marvel's == Marvels (no space inserted)
        .replace(/&/g, " and ") // Law & Order == Law and Order
        .normalize("NFD")
        .replace(/\p{M}/gu, "") // accents: Amélie == Amelie
        .replace(/[^\p{L}\p{N}]+/gu, " ") // keeps non-Latin scripts
        .replace(/\b(the|a|an)\b/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    const t = out.split(" ");
    const last = t.length - 1;
    if (last >= 1 && _ROMAN[t[last]]) t[last] = _ROMAN[t[last]];
    return t.join(" ");
}

// Extra query words allowed after a result title that is a PREFIX of the query
// ("Hero Name 1" → "Hero Name", "Show Title US" → "The Office"): sequel numbers (roman
// numerals are already digits after _normUni), a year, or a region code. Anything
// else ("9999", "Foo") means a different title.
const _REGION_SUFFIX = new Set(["us", "uk", "au", "ca", "nz", "jp", "kr", "de", "fr"]);
const _isAllowedSuffix = (t) => /^\d{1,2}$/.test(t) || /^(?:19|20)\d{2}$/.test(t) || _REGION_SUFFIX.has(t);

// Returns { sim, kind }. `kind` says WHAT the similarity rests on, so diagnostics can show the evidence
// behind a score instead of just a number: exact | subtitle-prefix | suffix-variant | possessive | overlap | none.
function _similarityDetail(query, candidate) {
    const q = _normUni(query);
    const r = _normUni(candidate);
    if (!q || !r) return { sim: 0, kind: "none" };
    if (q === r) return { sim: 1, kind: "exact" };
    const qa = q.split(" ");
    const ra = r.split(" ");
    // Different sequel numbers = different titles ("Title Part 3" must not match
    // "Title Part II"). Years are ignored; only compared when BOTH titles carry a number.
    const nums = (a) => a.filter((t) => /^\d+$/.test(t) && !/^(?:19|20)\d{2}$/.test(t)).join(",");
    const qn = nums(qa);
    const rn = nums(ra);
    if (qn && rn && qn !== rn) return { sim: 0, kind: "none" };
    const qs = new Set(qa);
    const rs = new Set(ra);
    // "Deadpool Wolverine" (file name, "&" dropped) vs "Deadpool & Wolverine" (TMDB): the connector "and" is not evidence either way,
    // so it is left out of the overlap score only. Exact match, containment and number rules above/below are untouched.
    const qc = new Set(qa.filter((t) => t !== "and"));
    const rc = new Set(ra.filter((t) => t !== "and"));
    let shared = 0;
    for (const w of qc) if (rc.has(w)) shared++;
    const overlap = qc.size && rc.size ? shared / Math.max(qc.size, rc.size) : 0;

    // Containment: one title is the START of the other ("Anime Title" vs
    // "Anime Title: Subtitle Words", "Hero Name 1" vs "Hero Name"), or the
    // result has a possessive brand in front ("Brand's The Character").
    // Infix/suffix hits ("Movie Title" in "Test Movie Title", "Sub Zero" in
    // "Mortal Kombat: Scorpion vs. Sub-Zero") are NOT containment.
    const startsWith = (long, short) => short.length < long.length && short.every((t, i) => long[i] === t);
    const endsWith = (long, short) => short.length < long.length && short.every((t, i) => long[long.length - short.length + i] === t);
    const possessive = /['\u2019]s\b/i.test(String(candidate));
    // A result that merely STARTS with the query counts as "title + subtitle" only when TMDB
    // writes a subtitle delimiter (":", " - ", dash). "Borat: Cultural Learnings…", "Demon
    // Slayer: Kimetsu no Yaiba" qualify; "Mr. Name_abc123.doc" and "The Title 2" (for a
    // file named "The Title") do not — extra words without a delimiter are a different title.
    const hasSubtitleDelimiter = /[:\u2013\u2014]|\s[-\u2013\u2014]\s/.test(String(candidate));
    const extras = qa.slice(ra.length); // query words beyond a result-title prefix
    const reversePrefix = startsWith(qa, ra) && extras.length <= 2 && extras.every(_isAllowedSuffix);
    // Result title ⊂ query with leftover query words that are NOT an allowed suffix
    // ("Unknown Title 9999" vs "Unknown Title"): the extra words are unexplained → not a
    // match. (Narrow: the opposite direction, query ⊂ result, keeps its overlap rules.)
    if (rs.size < qs.size && ra.every((w) => qs.has(w)) && !reversePrefix) return { sim: 0, kind: "none" };
    const subtitlePrefix = startsWith(ra, qa) && hasSubtitleDelimiter;
    const contained = subtitlePrefix || reversePrefix || (possessive && endsWith(ra, qa));
    const containKind = subtitlePrefix ? "subtitle-prefix" : reversePrefix ? "suffix-variant" : "possessive";
    const small = Math.min(qa.length, ra.length);
    const big = Math.max(qa.length, ra.length);
    const containment = contained ? Math.min(0.6 + 0.3 * (small / big), 0.84) : 0;
    const ov = overlap >= MIN_OVERLAP_ONLY ? overlap : 0;
    if (containment >= ov && containment > 0) return { sim: containment, kind: containKind };
    return ov > 0 ? { sim: ov, kind: "overlap" } : { sim: 0, kind: "none" };
}

function _similarity(query, candidate) {
    return _similarityDetail(query, candidate).sim;
}

// Movies: the year in a file name is the release year → strict table.
// Series: the year in a file name is often the EPISODE/SEASON year, not the premiere
// ("Only.Murders…S04E01.2024" vs first aired 2021), so drift AFTER the premiere is penalised
// only lightly; a file year BEFORE the premiere is logically impossible (flagged by `impossible`).
function _yearAdjustment(year, resultDate, isSeries = false) {
    if (!year) return { adj: 0, delta: null, impossible: false };
    const ry = parseInt(String(resultDate || "").slice(0, 4), 10);
    if (Number.isNaN(ry)) return { adj: -0.05, delta: null, impossible: false };
    const d = Math.abs(ry - year);
    if (isSeries) {
        if (year < ry - 1) return { adj: -0.35, delta: d, impossible: true };
        return { adj: d === 0 ? 0 : d <= 3 ? -0.02 : d <= 10 ? -0.05 : -0.15, delta: d, impossible: false };
    }
    return { adj: d === 0 ? 0 : d === 1 ? -0.05 : d <= 3 ? -0.15 : -0.35, delta: d, impossible: false };
}

// Scores every result; returns only acceptable ones, best first.
function _scoreResults(results, query, year, dateField, trust, rejected) {
    const out = [];
    for (const r of results || []) {
        if (!r || r.id == null) continue;
        let sim = 0;
        let kind = "none";
        for (const name of [r.title || r.name, r.original_title || r.original_name]) {
            if (!name) continue;
            const d = _similarityDetail(query, name);
            if (d.sim > sim) {
                sim = d.sim;
                kind = d.kind;
            }
        }
        const { adj, delta, impossible } = _yearAdjustment(year, r[dateField], dateField === "first_air_date");
        const final = Math.max(0, sim * trust + adj);
        if (impossible && _plausibleYear(year)) {
            if (rejected) rejected.push({ name: r.title || r.name || "?", date: String(r[dateField] || "").slice(0, 4), sim, final, reason: "file year precedes the first air date" });
            continue;
        }
        if (dateField === "release_date" && _plausibleYear(year) && delta !== null && delta > MAX_MOVIE_YEAR_GAP) {
            // Never auto-attach a movie whose release year is far from the year in the file name.
            if (rejected) rejected.push({ name: r.title || r.name || "?", date: String(r[dateField] || "").slice(0, 4), sim, final, reason: `year gap ${delta} > ${MAX_MOVIE_YEAR_GAP}` });
            continue;
        }
        // A movie matched only by WEAK title evidence (the file title is merely a prefix/overlap/variant of the TMDB title)
        // must also agree on the year within 1. Two years apart with a partial title is how "Fight.Club.2004" became the 2006
        // featurette "Movie Title: Extras Only". Exact-title matches keep the normal MAX_MOVIE_YEAR_GAP allowance.
        if (dateField === "release_date" && _plausibleYear(year) && delta !== null && delta > 1 && _WEAK_EVIDENCE.has(kind)) {
            if (rejected)
                rejected.push({ name: r.title || r.name || "?", date: String(r[dateField] || "").slice(0, 4), sim, final, reason: `weak title evidence (${kind}) with year gap ${delta} > 1` });
            continue;
        }
        // Backup candidates (trust < 1) may have DROPPED real words from the title
        // ("Two Words" → "Words"), so they may only match near-exactly, never by prefix/overlap.
        const allowed = trust >= 1 || sim >= CROSS_TYPE_MIN_SIMILARITY;
        if (allowed && sim >= MIN_SIMILARITY && final >= MATCH_ACCEPT) out.push({ result: r, sim, final, yearDelta: delta, trust, adj, kind });
        else if (rejected) rejected.push({ name: r.title || r.name || "?", date: String(r[dateField] || "").slice(0, 4), sim, final, reason: "" });
    }
    // Array.prototype.sort is stable → equal scores keep TMDB's own order.
    return out.sort((a, b) => b.final - a.final);
}

// match | ambiguous | none. A near-tie between DIFFERENT titles is only
// resolved when one is clearly more popular; otherwise nothing is attached.
function _decide(scored, fileLang = null) {
    if (!scored.length) return { status: "none" };
    const a = scored[0];
    // Every DIFFERENT result within MATCH_GAP of the top one is a rival.
    const tied = scored.filter((x) => x.result.id !== a.result.id && a.final - x.final < MATCH_GAP);
    if (!tied.length) return { status: "match", best: a };
    const pool = [a, ...tied].sort((x, y) => (y.result.popularity || 0) - (x.result.popularity || 0));
    const [top, next] = pool;
    const pt = top.result.popularity || 0;
    if (pt > 0 && pt >= MATCH_POP_RATIO * (next.result.popularity || 0)) return { status: "match", best: top };
    // Language evidence (tie-break ONLY, never overrides a clear score/popularity winner): a file that declares exactly
    // ONE language ("Hawa.2022.BENGALI") resolves a tie between same-title, same-year works when exactly one rival
    // has that original_language and every other rival is known to have a DIFFERENT one. Not used for dual/multi-audio
    // files or when any rival's language is unknown. Caveat: the tag can be a DUB language; hence tie-break only.
    if (fileLang && fileLang !== "en") {
        const langOf = (x) => x.result.original_language || null;
        const same = pool.filter((x) => langOf(x) === fileLang);
        if (same.length === 1 && pool.every((x) => langOf(x))) {
            console.log(`[TMDB] tie resolved by file language "${fileLang}": "${same[0].result.title || same[0].result.name}" id=${same[0].result.id}`);
            return { status: "match", best: same[0], via: "language" };
        }
    }
    return { status: "ambiguous", final: a.final, a: top, b: next };
}

// ── Search with per-lookup budget + small shared cache ──────────────────────
// Identical (kind, normalised query, year) searches within 10 minutes reuse
// the earlier response; only successful responses are cached. Cache hits do
// not count against the per-lookup request budget.
const _SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;
const _SEARCH_CACHE_MAX = 500;
const _searchCache = new Map(); // key -> { at, promise }

function _newBudget() {
    return { used: 0, max: MAX_SEARCHES };
}

// One cached, budgeted TMDB request. Failures propagate (and are not cached).
async function _cachedCall(budget, key, producer) {
    const hit = _searchCache.get(key);
    if (hit && Date.now() - hit.at < _SEARCH_CACHE_TTL_MS) return hit.promise;
    if (budget.used >= budget.max) return null; // budget exhausted → stop searching
    budget.used++;
    const promise = Promise.resolve().then(producer);
    _searchCache.set(key, { at: Date.now(), promise });
    if (_searchCache.size > _SEARCH_CACHE_MAX) _searchCache.delete(_searchCache.keys().next().value);
    // A failed request (network/API error) must stay retryable AND distinguishable
    // from "no match": drop it from the cache and let the error propagate.
    promise.catch(() => {
        if (_searchCache.get(key)?.promise === promise) _searchCache.delete(key);
    });
    return promise;
}

function _search(budget, kind, query, year) {
    const key = `${kind}|${_normUni(query)}|${year || ""}`;
    return _cachedCall(budget, key, async () => {
        const d = await (kind === "tv" ? tmdbFetch("/search/tv", { query, first_air_date_year: year || undefined }) : tmdbFetch("/search/movie", { query, year: year || undefined, page: 1 }));
        return Array.isArray(d?.results) ? d.results.slice(0, 10) : [];
    });
}

// TMDB's own search also matches ALTERNATE titles (romaji, regional names)
// that are not in the search result fields. When nothing passes title
// validation we ask TMDB for the alternate titles of the TOP 2 results only
// (bounded, cached, counted in the request budget) and accept an exact one.
function _altTitles(budget, kind, id) {
    return _cachedCall(budget, `alt|${kind}|${id}`, async () => {
        const d = await tmdbFetch(`/${kind}/${id}/alternative_titles`);
        const list = kind === "tv" ? d?.results : d?.titles;
        return Array.isArray(list) ? list.map((x) => x && x.title).filter(Boolean) : [];
    });
}

async function _rescueByAltTitles(budget, kind, pool, query, year, dateField, trust) {
    const out = [];
    for (const r of pool.slice(0, 2)) {
        if (!r || r.id == null) continue;
        const { adj, delta, impossible } = _yearAdjustment(year, r[dateField], dateField === "first_air_date");
        if (impossible || (delta !== null && delta > 3 && dateField === "release_date")) continue; // clearly another production — don't spend a request
        const titles = await _altTitles(budget, kind, r.id);
        if (titles === null) break; // budget exhausted
        let sim = 0;
        for (const t of titles) sim = Math.max(sim, _similarity(query, t));
        const final = Math.max(0, sim * trust + adj);
        if (sim >= CROSS_TYPE_MIN_SIMILARITY && final >= MATCH_ACCEPT) {
            console.log(`[TMDB] alternate title matched ${kind} "${query}" → "${r.title || r.name}" id=${r.id}`);
            out.push({ result: r, sim, final, yearDelta: delta, trust, adj, kind: "alt-title" });
        }
    }
    return out.sort((a, b) => b.final - a.final);
}

// Ordered, deduplicated, bounded query list: [{ q, trust }]
function _buildQueries(parsed, withPart) {
    const out = [];
    const seen = new Set();
    const add = (q, trust) => {
        const key = _normUni(q);
        if (!q || !key || seen.has(key) || out.length >= MAX_QUERIES) return;
        seen.add(key);
        out.push({ q: q.trim(), trust });
    };
    const base = String(parsed.title || "").trim();
    const cands = Array.isArray(parsed.titleCandidates) ? parsed.titleCandidates : [];
    // The phrase exactly as written in the file ("Movie Title Chapter 3 Subtitle") is searched
    // first: when TMDB has that exact title it settles the lookup in one request.
    if (withPart) for (const c of cands) if (c && c.source === "full-title" && c.title) add(c.title, SOURCE_TRUST["full-title"]);
    if (withPart) for (const v of buildMovieTitleCandidates(base, parsed.part)) add(v, 1);
    else add(base, 1);
    for (const c of cands) {
        const t = typeof c === "string" ? c : c && c.title;
        if (t) add(t, (c && SOURCE_TRUST[c.source]) || (typeof c === "string" ? 1 : 0.8));
    }
    const noYear = base.replace(/\s+(?:19|20)\d{2}$/, "").trim(); // legacy cleanT fallback (real years only: "9999" is not a year)
    if (noYear !== base) add(noYear, SOURCE_TRUST["no-trailing-year"]);
    return out;
}

// Runs queries (year search first, then year-less) until a high-confidence
// unambiguous match is found or the budget runs out.
// → { best: scoredEntry|null, ambiguous: bool }
async function _matchAcross({ kind, queries, year, budget, preferAnimated = false, strict = false, exactYear = false }) {
    const dateField = kind === "tv" ? "first_air_date" : "release_date";
    let best = null;
    let ambiguousFinal = -1;

    for (const { q, trust } of queries) {
        for (const y of year ? [year, null] : [null]) {
            const raw = await _search(budget, kind, q, y);
            if (raw === null) break; // budget exhausted
            let pool = raw;
            if (preferAnimated) {
                const anim = raw.filter((r) => r.genre_ids?.includes(16));
                if (anim.length) pool = anim;
            }
            const rejected = [];
            let scored = _scoreResults(pool, q, year, dateField, trust, rejected);
            if (!scored.length && pool.length) scored = await _rescueByAltTitles(budget, kind, pool, q, year, dateField, trust);
            const d = _decide(scored, budget && budget.languages);
            if (d.status === "none") {
                if (!pool.length) console.log(`[TMDB] no results ${kind} "${q}"${y ? ` y${y}` : ""}`);
                else {
                    const r0 = rejected.sort((a, b) => b.final - a.final)[0];
                    if (r0)
                        console.log(
                            `[TMDB] rejected ${kind} "${q}"${y ? ` y${y}` : ""}: best was "${r0.name}" (${r0.date || "?"}) sim=${r0.sim.toFixed(2)} score=${r0.final.toFixed(2)}${r0.reason ? ` — ${r0.reason}` : ""}`,
                        );
                }
                continue; // try the year-less search
            }
            if (d.status === "ambiguous") {
                console.log(`[TMDB] ambiguous ${kind} "${q}": "${d.a.result.title || d.a.result.name}" vs "${d.b.result.title || d.b.result.name}"`);
                ambiguousFinal = Math.max(ambiguousFinal, d.final);
                break;
            }
            const m = d.best;
            if (strict && (m.sim < CROSS_TYPE_MIN_SIMILARITY || (year && m.yearDelta !== null && m.yearDelta > (exactYear ? 0 : 1)))) break;
            // An undated result must not displace a dated plausible one found by the year-filtered search
            // (TMDB has undated junk entries: "The Character" #278177 would beat "Brand's The Character" 2017).
            const undatedRival = best && year && y === null && m.yearDelta === null && best.yearDelta !== null;
            if (!undatedRival && (!best || m.final > best.final)) best = m;
            if (m.final >= MATCH_HIGH) {
                console.log(
                    `[TMDB] ${kind} match "${q}" → "${m.result.title || m.result.name}" id=${m.result.id} score=${m.final.toFixed(2)} (sim=${m.sim.toFixed(2)} trust=${m.trust} year=${m.adj >= 0 ? "ok" : m.adj.toFixed(2)} via=${m.kind})`,
                );
                return { best, ambiguous: false };
            }
            // Series: a weak (< HIGH) hit from the year-FILTERED search must not stop the year-less search. The file
            // year is often an episode year, so first_air_date_year can hide the real show ("House.of.the.Dragon.S02E08.2024"
            // → only the 2024 special survives the filter). Best-of-both is kept via `best`; budget still applies.
            if (kind === "tv" && y !== null) continue;
            break; // plausible at this query: move to the next candidate
        }
        if (budget.used >= budget.max) break;
    }

    // An ambiguity only blocks a weaker/equal plausible match.
    if (best && ambiguousFinal >= 0 && best.final - ambiguousFinal < MATCH_GAP) best = null;
    if (best)
        console.log(
            `[TMDB] ${kind} plausible → "${best.result.title || best.result.name}" id=${best.result.id} score=${best.final.toFixed(2)} (sim=${best.sim.toFixed(2)} trust=${best.trust} year=${best.adj >= 0 ? "ok" : best.adj.toFixed(2)} via=${best.kind})`,
        );
    return { best, ambiguous: !best && ambiguousFinal >= 0 };
}

// ─── Main lookup ──────────────────────────────────────────────────────────────
// Contract unchanged: lookupMetadata(parsed) → details object | null.
//   null  = no acceptable match (genuine miss OR ambiguous — logged; callers
//           cache both as _notFound, see metadataStore.getMetadata)
//   throw = TMDB/network/API failure (callers must NOT cache; unchanged)

async function lookupMetadata(parsed) {
    const { title, type } = parsed;
    // A title that IS the number ("1923", "1883", "2012") was also read as the release year; that is not a year signal,
    // and would reject the real show (1923 premiered in 2022). Any other title keeps its parsed year.
    const year = String(title || "").trim() === String(parsed.year) ? undefined : parsed.year;

    if (!title || !title.trim()) {
        console.warn("[TMDB] lookupMetadata: empty title, skipping");
        return null;
    }

    const budget = _newBudget();
    budget.languages = !parsed.dualAudio && !parsed.multiAudio && Array.isArray(parsed.languages) && parsed.languages.length === 1 ? parsed.languages[0] : null;
    const tvQueries = _buildQueries(parsed, false);
    const movieQueries = _buildQueries(parsed, true);

    // ── Anime ─────────────────────────────────────────────────────────────────
    if (type === "anime") {
        const tv = await _matchAcross({ kind: "tv", queries: tvQueries, year, budget, preferAnimated: true });
        if (tv.best) {
            const details = await getTVDetails(tv.best.result.id);
            details.type = "anime";
            return details;
        }
        if (tv.ambiguous) return null;
        const mv = await _matchAcross({ kind: "movie", queries: tvQueries, year, budget, preferAnimated: true });
        if (mv.best) return { ...(await getMovieDetails(mv.best.result.id)), type: "anime" };
        console.log(`[TMDB] no match: "${title}" (anime)`);
        return null;
    }

    // ── Series ────────────────────────────────────────────────────────────────
    if (type === "series") {
        const tv = await _matchAcross({ kind: "tv", queries: tvQueries, year, budget });
        if (tv.best) return await getTVDetails(tv.best.result.id);
        if (tv.ambiguous) return null;

        // The year can be PART OF THE SHOW'S TITLE ("Show 1992", "Show 1988"): try "Title YYYY" as a TV title before
        // falling back to a movie. Near-exact only (strict), one extra search, and only when the TV lookup found nothing.
        if (_plausibleYear(year) && !new RegExp(`\\b${year}$`).test(String(title).trim())) {
            const ty = await _matchAcross({ kind: "tv", queries: [{ q: `${String(title).trim()} ${year}`, trust: 1 }], year: null, budget, strict: true });
            if (ty.best) {
                console.log(`[TMDB] series title includes the year: "${title} ${year}"`);
                return await getTVDetails(ty.best.result.id);
            }
            if (ty.ambiguous) return null;
        }

        // Cross-type fallback — near-exact title (and year, if known) required
        const mv = await _matchAcross({ kind: "movie", queries: movieQueries.slice(0, 3), year, budget, strict: true, exactYear: true });
        // exactYear: an EPISODE file matched to a movie needs the SAME year ("Show.1992.S01E11" must not become the 1993 film "Show").
        if (mv.best) {
            console.log(`[TMDB] cross-type: series → movie for "${title}"`);
            return await getMovieDetails(mv.best.result.id);
        }
        console.log(`[TMDB] no match: "${title}" (series)`);
        return null;
    }

    // ── Movie ─────────────────────────────────────────────────────────────────
    const mv = await _matchAcross({ kind: "movie", queries: movieQueries, year, budget });
    if (mv.best) {
        // Media-type validation: a file with no episode marker defaults to "movie". If the movie
        // match is NOT exact (score below the high threshold) and TMDB has a near-exact TV series
        // of the same name/year, the type is in doubt → do not auto-attach (one extra TV search).
        if (mv.best.final < MATCH_HIGH) {
            const tvCheck = await _matchAcross({ kind: "tv", queries: tvQueries.slice(0, 1), year, budget, strict: true });
            if (tvCheck.best) {
                console.log(
                    `[TMDB] type conflict: movie "${mv.best.result.title}" (score ${mv.best.final.toFixed(2)}) vs near-exact TV "${tvCheck.best.result.name}" id=${tvCheck.best.result.id} — resolved as series`,
                );
                return await getTVDetails(tvCheck.best.result.id);
            }
        }
        return await getMovieDetails(mv.best.result.id);
    }
    if (mv.ambiguous) return null;

    // Cross-type fallback — near-exact title (and year, if known) required
    const tv = await _matchAcross({ kind: "tv", queries: tvQueries.slice(0, 2), year, budget, strict: true });
    if (tv.best) {
        console.log(`[TMDB] cross-type: movie → series for "${title}"`);
        return await getTVDetails(tv.best.result.id);
    }

    console.log(`[TMDB] no match: "${title}" (${type})`);
    return null;
}

// ============================================================================
// ─── Merged enrichment patch layer (release-date backfill + certifications) ──
// SPEED FIX: this used to be TWO separate wrap layers stacked on top of each
// other (release-date-backfill wrap, then certification wrap on top of
// THAT). Because each wrap fully awaits the one underneath before doing its
// own extra work, that stacked 2-3 sequential round trips end-to-end for
// every single title. On top of that, the two layers were EACH independently
// calling GET /movie/{id}/release_dates — the exact same endpoint, fetched
// twice, thrown away once. Both problems fixed by merging into one wrap that
// fires everything it needs in parallel via Promise.all and shares the one
// release_dates fetch between both features.
//
// None of getMovieDetails/getTVDetails' own internal logic (still further
// up in this file) is touched — this wraps the fully-built function exactly
// like before, just as a single combined layer instead of two nested ones.
//
// Problem 1 (release-date backfill): some TMDB records have no release_date
// / first_air_date on the main endpoint (common for newer/regional/
// streaming-only titles). Falls back to alternate TMDB endpoints.
//
// Problem 2 (certifications): per-title certification (e.g. "PG-13") comes
// from a different endpoint per type:
//   Movie → GET /movie/{id}/release_dates   → results[].release_dates[].certification
//   TV    → GET /tv/{id}/content_ratings    → results[].rating
// enriched with human-readable meaning/order from TMDB's MASTER reference
// tables (GET /certification/movie/list, GET /certification/tv/list) —
// those are static, fetched once per server process, cached forever after.
//
// Anime routes through getMovieDetails/getTVDetails just like everything
// else (see lookupMetadata's anime branch), so it's covered automatically.
// ============================================================================

// Master reference tables — fetched once, reused for every title afterward.
// Only SUCCESSFUL responses are cached (a failed fetch stays retryable), and
// concurrent callers share one in-flight request per endpoint.
const _certListState = {
    movie: { cache: null, inflight: null },
    tv: { cache: null, inflight: null },
};

async function _getCertList(kind) {
    const state = _certListState[kind];
    if (state.cache) return state.cache;
    if (!state.inflight) {
        state.inflight = (async () => {
            try {
                const data = await tmdbFetchSafe(`/certification/${kind}/list`);
                if (data && data.certifications) state.cache = data.certifications;
                return state.cache || {};
            } finally {
                state.inflight = null; // settled — next miss may retry
            }
        })();
    }
    return state.inflight;
}

async function _getMovieCertList() {
    return _getCertList("movie");
}

async function _getTVCertList() {
    return _getCertList("tv");
}

// Cross-references one certification code against the master list for that
// country, returning the full {certification, meaning, order} entry. Falls
// back to a bare object (meaning/order null) if TMDB's master list doesn't
// have a matching entry for some reason.
function _lookupCertEntry(certList, country, certValue) {
    const entries = certList[country] || [];
    const found = entries.find((e) => e.certification === certValue);
    return found ? { certification: found.certification, meaning: found.meaning, order: found.order } : { certification: certValue, meaning: null, order: null };
}

// Pulls both the fallback release date AND the certification map out of the
// SAME already-fetched /movie/{id}/release_dates payload — one call serving
// two features instead of one call each.
function _extractFallbackReleaseDate(releaseDatesRaw) {
    const allDates = (releaseDatesRaw?.results || [])
        .flatMap((r) => r.release_dates || [])
        .map((d) => d.release_date)
        .filter(Boolean)
        .sort();
    return allDates[0] ? allDates[0].slice(0, 10) : null;
}

// LIMIT FIX: TMDB returns certifications for every country it has data for
// (often 15-20+) — nobody scrolls through that many badges. Keep only the
// top N, env-configurable via TMDB_CERT_COUNTRY_LIMIT (default 3).
// US (and GB as a secondary anchor) are prioritized if present, then the
// rest fill in whatever order TMDB returned them in.
const CERT_COUNTRY_LIMIT = parseInt(process.env.TMDB_CERT_COUNTRY_LIMIT || "3", 10);
const CERT_COUNTRY_PRIORITY = ["US", "GB"];

function _limitCertCountries(out) {
    const keys = Object.keys(out);
    if (keys.length <= CERT_COUNTRY_LIMIT) return out;

    const picked = CERT_COUNTRY_PRIORITY.filter((cc) => keys.includes(cc));
    for (const cc of keys) {
        if (picked.length >= CERT_COUNTRY_LIMIT) break;
        if (!picked.includes(cc)) picked.push(cc);
    }

    const limited = {};
    for (const cc of picked.slice(0, CERT_COUNTRY_LIMIT)) limited[cc] = out[cc];
    return limited;
}

function _extractMovieCertifications(releaseDatesRaw, certList) {
    const countries = releaseDatesRaw?.results || [];
    const out = {};
    for (const c of countries) {
        const codes = [...new Set((c.release_dates || []).map((d) => d.certification).filter((v) => v && v.trim()))];
        if (!codes.length) continue;
        // Sorted ascending by `order` (mildest → strictest), matching the
        // reference structure you gave. Capped to top 2 codes per country —
        // a country re-releasing with a second rating is rare and the extra
        // entries were just noise.
        out[c.iso_3166_1] = codes
            .map((code) => _lookupCertEntry(certList, c.iso_3166_1, code))
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
            .slice(0, 2);
    }
    return _limitCertCountries(out);
}

// Earliest season air_date, falling back to last_air_date, from /tv/:id —
// only fetched when firstAirDate is actually missing (rare), kept as a
// separate conditional step so the common case (date already present)
// doesn't pay for an extra call it doesn't need.
async function _fetchFallbackTVReleaseDate(tmdbId) {
    const data = await tmdbFetchSafe(`/tv/${tmdbId}`);
    if (!data) return null;
    const seasonDates = (data.seasons || [])
        .map((s) => s.air_date)
        .filter(Boolean)
        .sort();
    return seasonDates[0] || data.last_air_date || null;
}

function _extractTVCertifications(contentRatingsRaw, certList) {
    const countries = contentRatingsRaw?.results || [];
    const out = {};
    for (const c of countries) {
        if (!c.rating || !c.rating.trim()) continue;
        out[c.iso_3166_1] = [_lookupCertEntry(certList, c.iso_3166_1, c.rating)];
    }
    return _limitCertCountries(out);
}

// ── Movie: base call + release_dates (shared by date-fallback AND
// certifications) + cert master list, ALL in parallel. release_dates ends up
// fetched exactly once per movie no matter what, instead of 0-2 times.
const _origGetMovieDetails = getMovieDetails;
getMovieDetails = async function (tmdbId) {
    const [result, releaseDatesRaw, certList] = await Promise.all([_origGetMovieDetails(tmdbId), tmdbFetchSafe(`/movie/${tmdbId}/release_dates`), _getMovieCertList()]);
    if (!result) return result;
    _rememberReleaseDates(tmdbId, releaseDatesRaw); // v24: reused by verifyReleaseQualifier, avoids a 2nd request

    if (!result.releaseDate) {
        const fallbackDate = _extractFallbackReleaseDate(releaseDatesRaw);
        if (fallbackDate) {
            result.releaseDate = fallbackDate;
            result.year = parseInt(fallbackDate.slice(0, 4), 10);
        }
    }
    result.certifications = _extractMovieCertifications(releaseDatesRaw, certList);
    return result;
};

// ── TV/anime: base call + content_ratings (always needed) + cert master
// list, in parallel. The release-date fallback fetch is a DIFFERENT
// endpoint (/tv/{id}, not /content_ratings) and only actually needed when
// firstAirDate is missing (rare) — kept as a conditional follow-up so the
// common case doesn't pay for a call it doesn't need.
const _origGetTVDetails = getTVDetails;
getTVDetails = async function (tmdbId) {
    const [result, contentRatingsRaw, certList] = await Promise.all([_origGetTVDetails(tmdbId), tmdbFetchSafe(`/tv/${tmdbId}/content_ratings`), _getTVCertList()]);
    if (!result) return result;

    if (!result.firstAirDate) {
        const fallbackDate = await _fetchFallbackTVReleaseDate(tmdbId);
        if (fallbackDate) {
            result.firstAirDate = fallbackDate;
            result.year = parseInt(fallbackDate.slice(0, 4), 10);
        }
    }
    result.certifications = _extractTVCertifications(contentRatingsRaw, certList);
    return result;
};

// ============================================================================
// ─── Metadata upgrade patch layer (v18) ──────────────────────────────────────
// ADDITIVE ONLY — wraps the already-certified getMovieDetails/getTVDetails
// (the layer directly above) with ONE more parallel TMDB call each, same
// pattern as the certifications layer: everything fired together via
// Promise.all, nothing above this line touched.
//
// Re-adds fields that a previous cleanup pass removed as "confirmed unused"
// (collection, spokenLanguages, keywords, budget/revenue, networks,
// nextEpisodeAirDate) — the frontend now has planned uses for them (collection
// row, language/country badges, keyword search foundation, next-episode
// card). Nothing existing is removed, renamed, or restructured.
//
// Also applies TV aggregate_credits (whole-show cast/crew across every
// season, not just whichever episode happened to be the TMDB match) with a
// safe fallback to the existing per-episode credits if TMDB doesn't return
// usable aggregate data for a given show.
//
// PARSER_VERSION note: this changes both getMovieDetails' and getTVDetails'
// returned shape, so metadataStore.js's PARSER_VERSION was bumped to 18 in
// the same delivery — old cache entries auto-invalidate, no manual
// metadata.json deletion needed. See metadataStore.js version history.
// ============================================================================

// belongs_to_collection → safe object or null. Never fabricated.
function _mapCollection(bc) {
    if (!bc) return null;
    return {
        tmdbId: bc.id,
        name: bc.name,
        poster: imgUrl(POSTER_SIZE, bc.poster_path),
        backdrop: imgUrl(BACKDROP_SIZE, bc.backdrop_path),
    };
}

// spoken_languages[] → safe array
function _mapSpokenLanguages(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.map((l) => ({
        code: l.iso_639_1 || null,
        name: l.name || null,
        englishName: l.english_name || null,
    }));
}

// origin_country[] → safe array (movie or TV) — NOT production-company origin
function _mapOriginCountries(arr) {
    return Array.isArray(arr) ? arr.filter(Boolean) : [];
}

// keywords response shape differs by endpoint: movie → {keywords:[...]},
// tv → {results:[...]}. This is a backend/search foundation — not meant to
// be dumped prominently into the UI.
function _mapKeywords(raw) {
    const list = Array.isArray(raw?.keywords) ? raw.keywords : Array.isArray(raw?.results) ? raw.results : [];
    return list.map((k) => ({ tmdbId: k.id, name: k.name }));
}

// external_ids → structured object. The existing top-level `imdbId` string
// field is left completely untouched — this is an additional representation.
function _mapExternalIds(ext, tmdbId) {
    return {
        imdb: ext?.imdb_id || null,
        tmdb: tmdbId != null ? String(tmdbId) : null,
        wikidata: ext?.wikidata_id || null,
    };
}

// TV aggregate_credits crew items carry a jobs[] array instead of a single
// job — flatten to one entry per job so shapeCrew()'s KEEP-set filter/dedupe
// applies exactly the same way it does for regular movie/TV credits.
function _flattenAggregateCrew(arr) {
    if (!Array.isArray(arr)) return [];
    const out = [];
    for (const c of arr) {
        const jobs = Array.isArray(c.jobs) && c.jobs.length ? c.jobs.map((j) => j.job) : [];
        for (const job of jobs) {
            out.push({ id: c.id, name: c.name, job, department: c.department, profile_path: c.profile_path });
        }
    }
    return out;
}

// Deterministic trailer scoring: YouTube > official > Trailer > Teaser >
// Featurette/Clip, tie-broken by newest publish date. Replaces the base
// function's naive "first Trailer-type video" pick with an intelligent one,
// using the full (untrimmed) videos.results TMDB gave us — the existing
// trimmed `videos` array on the result object is left exactly as-is.
function _scoreVideoForTrailer(v) {
    let score = 0;
    if (v.site === "YouTube") score += 100;
    if (v.official) score += 50;
    if (v.type === "Trailer") score += 40;
    else if (v.type === "Teaser") score += 30;
    else if (v.type === "Featurette") score += 10;
    else if (v.type === "Clip") score += 5;
    if (typeof v.size === "number" && v.size >= 1080) score += 5;
    return score;
}

function _pickBestTrailerKey(videosResults) {
    // Only YouTube entries with a real key are eligible — a non-YouTube key
    // can't be played by the frontend's YouTube embed.
    const list = (Array.isArray(videosResults) ? videosResults : []).filter((v) => v && v.site === "YouTube" && v.key);
    if (!list.length) return null;
    const sorted = [...list].sort((a, b) => {
        const diff = _scoreVideoForTrailer(b) - _scoreVideoForTrailer(a);
        if (diff !== 0) return diff;
        return new Date(b.published_at || 0) - new Date(a.published_at || 0);
    });
    return sorted[0]?.key || null;
}

const _origGetMovieDetailsV2 = getMovieDetails;
getMovieDetails = async function (tmdbId) {
    const [result, extra] = await Promise.all([_origGetMovieDetailsV2(tmdbId), tmdbFetchSafe(`/movie/${tmdbId}`, { append_to_response: "keywords,external_ids,videos" })]);
    if (!result) return result;

    result.collection = _mapCollection(extra?.belongs_to_collection);
    result.spokenLanguages = _mapSpokenLanguages(extra?.spoken_languages);
    result.originCountries = _mapOriginCountries(extra?.origin_country);
    result.keywords = _mapKeywords(extra?.keywords);
    result.externalIds = _mapExternalIds(extra?.external_ids, tmdbId);
    result.financials = {
        budget: extra?.budget || null,
        revenue: extra?.revenue || null,
    };
    result.trailer = _pickBestTrailerKey(extra?.videos?.results) || result.trailer;
    return result;
};

const _origGetTVDetailsV2 = getTVDetails;
getTVDetails = async function (tmdbId) {
    const [result, extra] = await Promise.all([_origGetTVDetailsV2(tmdbId), tmdbFetchSafe(`/tv/${tmdbId}`, { append_to_response: "aggregate_credits,keywords,external_ids,videos" })]);
    if (!result) return result;

    result.spokenLanguages = _mapSpokenLanguages(extra?.spoken_languages);
    result.originCountries = _mapOriginCountries(extra?.origin_country);
    result.keywords = _mapKeywords(extra?.keywords);
    result.externalIds = _mapExternalIds(extra?.external_ids, tmdbId);
    result.networks = (extra?.networks || []).map((n) => ({
        id: n.id,
        name: n.name,
        logo: imgUrl(LOGO_SIZE, n.logo_path),
    }));
    result.episodeSchedule = {
        lastAirDate: extra?.last_air_date || null,
        nextAirDate: extra?.next_episode_to_air?.air_date || null,
        nextEpisode: extra?.next_episode_to_air
            ? {
                  season: extra.next_episode_to_air.season_number,
                  episode: extra.next_episode_to_air.episode_number,
                  name: extra.next_episode_to_air.name,
                  airDate: extra.next_episode_to_air.air_date,
              }
            : null,
    };
    // TMDB's /tv endpoint has no budget/revenue data at all — it's a movie-only
    // concept on TMDB's side, not something we're failing to fetch. Kept null
    // (never fabricated) purely so the frontend can read `financials` off
    // movie AND series/anime without a type check.
    result.financials = {
        budget: null,
        revenue: null,
    };
    result.trailer = _pickBestTrailerKey(extra?.videos?.results) || result.trailer;

    // Aggregate credits represent the show across ALL seasons — prefer them
    // for cast/crew when TMDB actually returned usable data. If not (some
    // shows genuinely have no aggregate_credits), the existing per-episode
    // cast/crew from the base layer is left untouched — safe degrade.
    const aggCast = extra?.aggregate_credits?.cast;
    if (Array.isArray(aggCast) && aggCast.length) {
        result.cast = shapeCast(
            aggCast.map((c) => ({ ...c, character: c.roles?.[0]?.character || null })),
            15,
        );
    }
    const aggCrew = extra?.aggregate_credits?.crew;
    if (Array.isArray(aggCrew) && aggCrew.length) {
        result.crew = shapeCrew(_flattenAggregateCrew(aggCrew));
    }

    return result;
};

// Last resort: if TMDB has no date anywhere but the filename itself had a
// parsed year, use that so the UI never shows a completely empty year.
const _origLookupMetadata = lookupMetadata;
lookupMetadata = async function (parsed) {
    const result = await _origLookupMetadata(parsed);
    if (result && !result.year && parsed && parsed.year) {
        result.year = parsed.year;
        if (result.type === "movie" && !result.releaseDate) {
            result.releaseDate = `${parsed.year}-01-01`;
        }
        if ((result.type === "series" || result.type === "anime") && !result.firstAirDate) {
            result.firstAirDate = `${parsed.year}-01-01`;
        }
    }
    return result;
};

// ============================================================================
// ─── Release-qualifier layer (v24) ───────────────────────────────────────────
// ADDITIVE ONLY. Three separate concerns, kept apart on purpose:
//   1. DETECTION    nameParser.js sets the optional `parsed.releaseQualifier` ("Encore", "Re-Release").
//   2. IDENTITY     which TMDB movie IS this? (a) a dedicated record for the retitled release, if TMDB has one, via the
//                   ordinary matcher; else (b) _matchReleaseQualified(): the ORIGINAL film — title decides, the file year
//                   does not (it is the RE-release year, so the ordinary year gap would reject the original).
//   3. VERIFICATION verifyReleaseQualifier(): does TMDB hold any release-date evidence for that claimed year?
//                   Stored beside the metadata as `releaseVerification`; never changes year / releaseDate.
// Files WITHOUT releaseQualifier go straight to the previous lookupMetadata, untouched.
// ============================================================================

// release_dates payload that getMovieDetails already fetched (see hook above) — small, bounded, short-lived.
const _RELEASE_DATES_TTL_MS = 10 * 60 * 1000;
const _RELEASE_DATES_MAX = 200;
const _releaseDatesMemo = new Map(); // tmdbId -> { at, raw }

function _rememberReleaseDates(tmdbId, raw) {
    if (tmdbId == null || !raw || !Array.isArray(raw.results)) return;
    _releaseDatesMemo.set(String(tmdbId), { at: Date.now(), raw });
    if (_releaseDatesMemo.size > _RELEASE_DATES_MAX) _releaseDatesMemo.delete(_releaseDatesMemo.keys().next().value);
}

function _recallReleaseDates(tmdbId) {
    const hit = _releaseDatesMemo.get(String(tmdbId));
    if (!hit) return null;
    if (Date.now() - hit.at > _RELEASE_DATES_TTL_MS) {
        _releaseDatesMemo.delete(String(tmdbId));
        return null;
    }
    return hit.raw;
}

// TMDB release types: 1 premiere, 2 theatrical (limited), 3 theatrical, 4 digital, 5 physical, 6 TV.
// Only theatrical dates count as evidence of a theatrical re-release: a 2026 digital/physical date on a 2019 film is
// an ordinary home-media release, not an "Encore".
const _THEATRICAL_RELEASE_TYPES = new Set([2, 3]);
const _EVIDENCE_LIMIT = 5;

function _verification(status, claimedYear, extra = {}) {
    return { status, source: "tmdb", claimedYear: Number.isInteger(claimedYear) ? claimedYear : null, matchedYear: null, evidence: [], ...extra };
}

/**
 * Conservative release verification. Never throws for TMDB problems; never treats the qualifier itself as proof.
 *   not_applicable : no qualifier
 *   unverified     : TV (movie rules are not applied to series), bad input, TMDB failure, or no supporting dates
 *   evidence_found : TMDB lists a THEATRICAL release date in the claimed year, later than the original release year.
 *                    This supports "released again in <year>", NOT the exact "Encore" branding
 *                    (`noteMatchesQualifier` is true only when TMDB's own release note mentions it).
 */
async function verifyReleaseQualifier({ kind = "movie", tmdbId = null, originalYear = null, claimedYear = null, qualifier = null, releaseDatesRaw = null } = {}) {
    if (!qualifier) return { status: "not_applicable", source: null, claimedYear: null, matchedYear: null, evidence: [] };
    if (kind !== "movie") return _verification("unverified", claimedYear, { reason: "tv-not-supported" });
    if (tmdbId == null || !_plausibleYear(claimedYear)) return _verification("unverified", claimedYear, { reason: "missing-id-or-year" });
    if (Number.isInteger(originalYear) && originalYear >= claimedYear) return _verification("unverified", claimedYear, { reason: "claimed-year-not-after-original" });

    let raw = releaseDatesRaw && Array.isArray(releaseDatesRaw.results) ? releaseDatesRaw : _recallReleaseDates(tmdbId);
    if (!raw) {
        try {
            raw = await tmdbFetch(`/movie/${tmdbId}/release_dates`);
        } catch (err) {
            console.warn(`[TMDB] release verification skipped for movie ${tmdbId}: ${err.message}`);
            return _verification("unverified", claimedYear, { reason: "lookup-failed" });
        }
        _rememberReleaseDates(tmdbId, raw);
    }
    if (!raw || !Array.isArray(raw.results)) return _verification("unverified", claimedYear, { reason: "no-release-data" });

    const qualRe = new RegExp(String(qualifier).replace(/[^A-Za-z0-9]+/g, "[\\s-]*"), "i");
    const evidence = [];
    let noteMatchesQualifier = false;
    for (const c of raw.results) {
        if (!c || !Array.isArray(c.release_dates)) continue;
        for (const d of c.release_dates) {
            if (!d || typeof d.release_date !== "string") continue;
            if (parseInt(d.release_date.slice(0, 4), 10) !== claimedYear) continue;
            if (!_THEATRICAL_RELEASE_TYPES.has(d.type)) continue;
            const note = typeof d.note === "string" && d.note.trim() ? d.note.trim() : null;
            if (note && qualRe.test(note)) noteMatchesQualifier = true;
            evidence.push({ country: typeof c.iso_3166_1 === "string" ? c.iso_3166_1 : null, date: d.release_date.slice(0, 10), type: d.type, note });
        }
    }
    if (!evidence.length) return _verification("unverified", claimedYear, { reason: "no-theatrical-release-in-claimed-year" });
    // collect EVERYTHING first, then keep the earliest few — keeping the first N in response order could drop the earliest date
    evidence.sort((x, y) => String(x.date).localeCompare(String(y.date)));
    evidence.length = Math.min(evidence.length, _EVIDENCE_LIMIT);
    return _verification("evidence_found", claimedYear, { matchedYear: claimedYear, evidence, noteMatchesQualifier });
}

// Identity matching for a file with a release qualifier. Differences from _matchAcross, all deliberate:
//   • the file year is NOT sent to TMDB and NOT used for scoring/gap rejection (it is the re-release year)
//   • only STRONG title evidence qualifies (exact / alternate-title, sim ≥ MATCH_HIGH); prefix/overlap hits never do
//   • existing ambiguity/popularity tie-break (_decide) is reused as-is
//   • the winner must be dated and must predate the file year (a "re-release" of a later film is not a re-release)
// → { best, ambiguous }
async function _matchReleaseQualified({ queries, year, budget }) {
    for (const { q, trust } of queries) {
        const raw = await _search(budget, "movie", q, null);
        if (raw === null) break; // budget exhausted
        const isStrong = (s) => !_WEAK_EVIDENCE.has(s.kind) && s.sim >= MATCH_HIGH;
        // strong-match filter FIRST: a weak hit ("<Title>: Origins") must not suppress the alternate-title rescue
        let strong = _scoreResults(raw, q, null, "release_date", trust, null).filter(isStrong);
        if (!strong.length && raw.length) strong = (await _rescueByAltTitles(budget, "movie", raw, q, null, "release_date", trust)).filter(isStrong);
        // only dated records that predate the file year may compete — an ineligible (later) film must not win the
        // popularity contest and then be rejected, leaving the eligible original film unconsidered
        strong = strong.filter((s) => {
            const y = parseInt(String(s.result?.release_date || "").slice(0, 4), 10);
            return Number.isInteger(y) && y < year;
        });
        const d = _decide(strong, budget && budget.languages);
        if (d.status === "ambiguous") {
            console.log(`[TMDB] release-qualifier: ambiguous movie "${q}": "${d.a.result.title}" vs "${d.b.result.title}"`);
            return { best: null, ambiguous: true };
        }
        if (d.status !== "match") continue;
        const ry = parseInt(String(d.best.result.release_date || "").slice(0, 4), 10);
        if (!Number.isInteger(ry) || ry >= year) {
            console.log(`[TMDB] release-qualifier: rejected "${d.best.result.title}" (${Number.isNaN(ry) ? "undated" : ry}) — not earlier than file year ${year}`);
            continue;
        }
        console.log(`[TMDB] release-qualifier: movie match "${q}" → "${d.best.result.title}" (${ry}) id=${d.best.result.id}, file year ${year} treated as re-release year`);
        return { best: d.best, ambiguous: false };
    }
    return { best: null, ambiguous: false };
}

// A file matched to the ORIGINAL film must not look identical to the plain release of that film in the library
// (same title, same year, side by side). Present it as the re-release the file says it is, and keep TMDB's real values
// in separate fields (tmdbTitle / tmdbYear / tmdbReleaseDate). releaseDate becomes the first theatrical date TMDB lists in
// the claimed year when there is one; otherwise it is left as TMDB's.
function _presentAsRelease(d, qualifier, fileYear) {
    d.tmdbTitle = d.title ?? null;
    d.tmdbYear = d.year ?? null;
    d.tmdbReleaseDate = d.releaseDate ?? null;
    const qRe = new RegExp(String(qualifier).replace(/[^A-Za-z0-9]+/g, "[\\s-]*") + "\\s*$", "i");
    if (typeof d.title === "string" && d.title && !qRe.test(d.title)) d.title = `${d.title} ${qualifier}`;
    d.year = fileYear;
    const rv = d.releaseVerification;
    const dates =
        rv && rv.status === "evidence_found" && Array.isArray(rv.evidence)
            ? rv.evidence
                  .map((e) => e && e.date)
                  .filter(Boolean)
                  .sort()
            : [];
    if (dates.length) d.releaseDate = dates[0];
    return d;
}

// What did the ordinary matcher return for "<title> <qualifier>"? Decided by the record's OWN title, never by how it was
// found (fuzzy search, alternate title, …):
//   • title carries the qualifier            → a real dedicated record. Use it if it has anything to show, else keep it only
//                                              as a last resort (done:false) while the original film is tried.
//   • title does NOT carry it, and is older  → it is the plain film that was reached by a fuzzy / alternate-title match.
//                                              Present it as the re-release (this is the original film, found early).
//   • anything else                          → not provably the same film: ignore it.
// → { done: true, value }  = final answer     |  { done: false, value } = keep going (value = last-resort record or null)
async function _settleDedicatedRecord(d, qualifier, fileYear) {
    if (!d) return { done: false, value: null };
    if (d.type !== "movie") return { done: true, value: d };
    const qRe = new RegExp("\\b" + String(qualifier).replace(/[^A-Za-z0-9]+/g, "[\\s-]*") + "\\b", "i");
    const own = qRe.test(String(d.title || "")) || qRe.test(String(d.originalTitle || ""));
    if (own) {
        d.releaseQualifier = qualifier;
        if (d.poster || d.overview) return { done: true, value: d };
        console.log(`[TMDB] release-qualifier: dedicated record id=${d.tmdbId} is empty (no poster/overview) — trying the original film`);
        return { done: false, value: d };
    }
    if (_plausibleYear(fileYear) && Number.isInteger(d.year) && d.year < fileYear) {
        console.log(`[TMDB] release-qualifier: "${d.title}" (${d.year}) id=${d.tmdbId} is the original film (matched via alternate/fuzzy title) — presenting as ${qualifier} ${fileYear}`);
        d.releaseQualifier = qualifier;
        d.releaseVerification = await verifyReleaseQualifier({ kind: "movie", tmdbId: d.tmdbId, originalYear: d.year, claimedYear: fileYear, qualifier });
        return { done: true, value: _presentAsRelease(d, qualifier, fileYear) };
    }
    return { done: false, value: null };
}

const _prevLookupMetadata = lookupMetadata;
lookupMetadata = async function (parsed) {
    const qualifier = parsed && typeof parsed.releaseQualifier === "string" ? parsed.releaseQualifier.trim() : "";
    if (!qualifier) return _prevLookupMetadata(parsed); // ordinary files: behaviour unchanged

    const { releaseQualifier: _q, ...plain } = parsed; // the qualifier never goes into a search or the previous layers

    // TV: movie re-release rules do not apply. Normal lookup; only mark the verification as unverified.
    if (parsed.type === "series" || parsed.type === "anime") {
        const result = await _prevLookupMetadata(plain);
        if (result) result.releaseVerification = await verifyReleaseQualifier({ kind: "tv", qualifier });
        return result;
    }

    // 1) DEDICATED RECORD. Some re-releases are official retitles with their OWN TMDB record ("<Title> Encore", dated
    //    with the re-release year). Look for it first with the full title + file year through the ordinary, unchanged matcher.
    let dedicated = await _prevLookupMetadata({ ...plain, title: `${parsed.title} ${qualifier}` });
    const settled = await _settleDedicatedRecord(dedicated, qualifier, parsed.year);
    if (settled.done) return settled.value;
    dedicated = settled.value;

    // 2) ORIGINAL FILM. Title decides identity; the file year is the re-release year and is not used as a filter.
    const year = parsed.year;
    if (parsed.title && _plausibleYear(year)) {
        const budget = _newBudget();
        budget.languages = !parsed.dualAudio && !parsed.multiAudio && Array.isArray(parsed.languages) && parsed.languages.length === 1 ? parsed.languages[0] : null;
        const m = await _matchReleaseQualified({ queries: _buildQueries(parsed, true), year, budget });
        if (m.best) {
            const details = await getMovieDetails(m.best.result.id);
            details.releaseQualifier = qualifier;
            details.releaseVerification = await verifyReleaseQualifier({ kind: "movie", tmdbId: details.tmdbId, originalYear: details.year, claimedYear: year, qualifier });
            return _presentAsRelease(details, qualifier, year);
        }
    }

    // Nothing better: the (possibly empty) dedicated record, else the safe no-match.
    return dedicated || null;
};

// ============================================================================
// ─── Trailer discovery (v20) ─────────────────────────────
// ADDITIVE ONLY. Powers trailerController.js's discover feed: NEW
// movies/series from production companies already in your library, that
// you don't own yet. Does NOT touch metadata.json / PARSER_VERSION — results
// are cached separately in trailers.json via trailerStore.js.
//
// Not the full getMovieDetails/getTVDetails pipeline on purpose: no
// credits/reviews/OMDB/company-detail fetches needed just to know a trailer
// exists — keeps discovery cheap even across many studios/pages.
// ============================================================================

// Only titles releasing within this window count as "new" — otherwise every
// studio dumps its entire back catalog into the discover row. No upper bound,
// so upcoming/unreleased titles are included too (Plex shows those as well).
function _discoverCutoffDate() {
    const days = parseInt(process.env.TMDB_DISCOVER_WINDOW_DAYS || "180", 10);
    const d = new Date();
    d.setDate(d.getDate() - days);
    return d.toISOString().slice(0, 10);
}

// mediaType: "movie" | "tv" (series + anime both live under /tv on TMDB —
// caller maps its own type before calling this).
async function discoverByCompany(companyId, mediaType, page = 1) {
    const endpoint = mediaType === "tv" ? "/discover/tv" : "/discover/movie";
    const sortField = mediaType === "tv" ? "first_air_date.desc" : "primary_release_date.desc";
    const dateParam = mediaType === "tv" ? "first_air_date.gte" : "primary_release_date.gte";

    const data = await tmdbFetchSafe(endpoint, {
        with_companies: companyId,
        sort_by: sortField,
        [dateParam]: _discoverCutoffDate(),
        include_adult: false,
        page,
    });
    return data?.results || [];
}

// Lightweight videos-only fetch for one discovered result — reuses the same
// deterministic trailer scoring (_pickBestTrailerKey / _scoreVideoForTrailer)
// the main pipeline uses, so "best trailer" logic never drifts between the
// two features.
async function getVideosFor(tmdbId, mediaType) {
    const endpoint = mediaType === "tv" ? `/tv/${tmdbId}/videos` : `/movie/${tmdbId}/videos`;
    const data = await tmdbFetchSafe(endpoint);
    const yt = (data?.results || []).filter((v) => v.site === "YouTube");
    const trailer = _pickBestTrailerKey(yt);
    const videos = yt
        .filter((v) => ["Trailer", "Teaser"].includes(v.type))
        .slice(0, 3)
        // published_at is what powers the "New Trailers" freshness sort in
        // trailerController.js — when the TRAILER was published on YouTube,
        // not the movie/show's own release date.
        .map((v) => ({ type: v.type, key: v.key, name: v.name, publishedAt: v.published_at || null }));
    const trailerVideo = videos.find((v) => v.key === trailer);
    return { trailer, trailerPublishedAt: trailerVideo?.publishedAt || videos[0]?.publishedAt || null, videos };
}

// ============================================================================
// ─── Type correction from the matched record ─────────────────────────────────
// ============================================================================
// The file name decides the first guess of the type, but many episodic files carry no anime marker and were
// stored as "series" even though the matched TMDB record is Japanese animation. The record is the better
// evidence: genre "Animation" AND (original language "ja" OR origin country "JP") → type "anime".
// Applies to TV records only; movie records keep their type. A record already typed "anime" is untouched.
function _isAnimeRecord(rec) {
    if (!rec || rec.type !== "series") return false;
    const animated = Array.isArray(rec.genres) && rec.genres.some((g) => String(g).toLowerCase() === "animation");
    if (!animated) return false;
    const japaneseLang = typeof rec.language === "string" && rec.language.toLowerCase() === "ja";
    const japaneseOrigin = Array.isArray(rec.originCountries) && rec.originCountries.includes("JP");
    return japaneseLang || japaneseOrigin;
}

const _typeCorrectionPrevLookup = lookupMetadata;
lookupMetadata = async function (parsed) {
    const result = await _typeCorrectionPrevLookup(parsed);
    if (_isAnimeRecord(result)) result.type = "anime";
    return result;
};

module.exports = {
    lookupMetadata,
    searchMovie,
    searchTV,
    searchAnime,
    getMovieDetails,
    getTVDetails,
    getSeasonDetails,
    discoverByCompany,
    getVideosFor,
    fetchReviewIds, // all current TMDB review ids of one title (see fetchReviews above)
    fetchReviewsFull, // full review objects for reviewStore.importReviews (null = TMDB unreachable / no key)
    fetchTitleLogo, // title logo URL for the Home cards (null = none, throws when TMDB is unreachable)
    isTmdbConfigured, // is a TMDB key available right now?
    tmdbFetch, // server-side TMDB proxy (metadataController.getTmdbItem)
    // OMDb layer (IMDb title + season/episode ratings) — consumed by metadataStore.js
    fetchOmdbRatings,
    fetchOmdbSeason,
    fetchOmdbEpisodeVotes,
    isOmdbConfigured,
    isOmdbPaused,
    parseImdbRating, // (exported for tests)
    parseImdbVotes, // (exported for tests)
    verifyReleaseQualifier, // v24: conservative re-release evidence check (see release-qualifier layer)
    _settleDedicatedRecord, // v24 (exported for tests)
};
