"use strict";

const fs = require("fs");
const path = require("path");
const { parseFilename } = require("./nameParser");
const { lookupMetadata, getSeasonDetails, fetchOmdbRatings, fetchOmdbSeason, fetchOmdbEpisodeVotes, isOmdbConfigured, isOmdbPaused } = require("./tmdb");

const STORE_FILE = path.join(__dirname, "..", "data", "metadata.json");

// ── Version history ────────────────────────────────────────────────────────────
// Bump whenever parser logic or TMDB matching changes significantly.
// All cache entries below this version are purged at startup and re-fetched.
//
//   1-3 — original parser iterations
//   4   — fuzzy year (±1), title similarity scoring
//   5-6 — intermediate fixes
//   7   — error swallowing fix (network errors no longer cached as _notFound)
//   8   — TMDB dual auth (Bearer + api_key), Friends 1x01 title fix,
//          parsed object no longer stored in cache (cleaner media.json)
//   9   — expanded schema: ratings{tmdb,imdb,rt,metascore}, reviews, crew,
//          cast.tmdbPersonId, videos[], imdbId
//          (this comment previously also listed keywords, watchProviders,
//          tmdbEpisodeId, guestStars, networks, collection, contentRating —
//          watchProviders never actually existed in tmdb.js, and the rest
//          were removed from tmdb.js as unused dead weight; see tmdb.js)
//   10  — "date" field added: ISO timestamp of when the file was FIRST added
//          to the server (first ever cache write). Preserved across refreshes.
//   11  — _sourceTitle self-heal: every entry (found + _notFound) now stores
//          the parsed title that was used to produce it. getMetadata() compares
//          the LIVE parsed title against _sourceTitle on every read — if they
//          differ (i.e. nameParser output changed for this file, e.g. a site-
//          prefix stripping fix), the cache entry is treated as stale and
//          re-fetched regardless of _parserVersion or _notFound TTL. This is
//          what actually fixes "parser improved but old _notFound sticks
//          forever" — before v11 that class of bug required a manual
//          PARSER_VERSION bump to force a global purge. Old entries (no
//          _sourceTitle) are untouched by this check and fall back to the
//          normal version/TTL validity path — they self-heal the next time
//          they're written (setCache/setNotFound always stamp _sourceTitle now).
//   12  — CLEANUP: removed the duplicate `_title` field from setNotFound().
//          It always held the exact same value as `_sourceTitle` and was
//          never read anywhere in the codebase — pure dead weight bloating
//          metadata.json. `_sourceTitle` is the one actually used for the
//          drift check.
//   13  — tmdb.js schema change: added `studios` (production company names)
//          and `certifications` (per-country age rating, with meaning/order)
//          to both movie and TV/anime output.
//   14  — tmdb.js schema change: renamed `studios` (name-only strings) to
//          `production_companies` (full objects: tmdbCompanyId, name, logo,
//          originCountry, description, headquarters, homepage,
//          parentCompany) via a new GET /company/{id} lookup, cached per
//          company id across the whole library.
//   15  — tmdb.js schema change: removed the redundant `seasonNumber` field
//          from the single-season `metadata.seasonDetails` object attached
//          by lookupMetadata (duplicated the season's own key elsewhere in
//          the response). getSeasonDetails() itself is unchanged — anything
//          else calling it directly still gets seasonNumber as before.
//   16  — shapeCast/shapeCrew null fix: cast.name/character and
//          crew.name/job/department now fall back to "Unknown"/"Unknown
//          Role" instead of passing through TMDB's raw null/"" for
//          guest/uncredited/combined-credit rows. Cast entries with no
//          usable name at all are dropped instead of kept as a blank card.
//   17  — certifications trimmed: capped to top 3 countries (US/GB
//          prioritized, env TMDB_CERT_COUNTRY_LIMIT) instead of every
//          country TMDB has data for; each country capped to 2 codes.
//   18  — tmdb.js schema change (metadata upgrade patch layer): added
//          collection, spokenLanguages, originCountries, keywords,
//          externalIds{imdb,tmdb,wikidata}, financials{budget,revenue} to
//          movie output; spokenLanguages, originCountries, keywords,
//          externalIds, networks, episodeSchedule{lastAirDate,nextAirDate,
//          nextEpisode} to TV/anime output. TV/anime cast+crew now prefer
//          aggregate_credits (whole-show, all seasons) with fallback to the
//          existing per-episode credits. shapeCrew's KEEP job set widened
//          (Producer, Executive Producer, Editor, Production Designer,
//          Costume Designer, Casting added) and its limit raised 10 → 15.
//          `trailer` now uses deterministic scoring (site/official/type/
//          date) instead of "first Trailer-type video" — same field, better
//          pick. No existing field removed, renamed, or restructured.
//   19  — tmdb.js schema change: `financials{budget,revenue}` added to
//          TV/anime output too (was movie-only in v18). Always {null,null}
//          on TV/anime — TMDB's /tv endpoint has no budget/revenue data at
//          all, this is schema parity only, never fabricated.
//
//   21  — nameParser.js: "Show 2nd Season - 05" / "Show - Season 2 - Episode 05" → season field (one library group per
//          show, not per season); "Show - OVA 02" → episode 2; duplicate "(YYYY)" no longer left in the title; folder
//          context for title-less names ("Show/Season 2/S02E05.mkv"). tmdb.js: weak title evidence needs year within 1.
//
//   20  — matcher + parser accuracy round (no cached field changed; cached MATCHES may now differ):
//          tmdb.js: weak year-filtered TV hit no longer blocks the year-less search;
//          undated entries can't displace dated ones; "Title YYYY" TV lookup; series→movie cross-type
//          needs the SAME year; file language breaks same-title ties. nameParser.js: extension-less names no longer lose
//          the year/episode (a dotted episode name was typed as a movie), absolute episodes ("Title - 220" ≠ S2E20), more site
//          prefixes. hasTitleDrifted() only catches TITLE changes, so matcher-only fixes need this bump to re-fetch.
//
//   ⚠ IMPORTANT (read this before shipping ANY tmdb.js change): this version
//   number is the ONLY thing that saves you from manually deleting
//   metadata.json + restarting every time tmdb.js's returned object shape
//   changes. Whenever you add/rename/restructure ANY field that
//   getMovieDetails/getTVDetails/getSeasonDetails returns — not just
//   nameParser.js changes — bump this number by 1 and add a line above
//   describing what changed. That's it. On the next server start, every
//   cached entry with an older _parserVersion is automatically treated as
//   stale and silently re-fetched from TMDB the next time that file is
//   requested (lazy, per-item, as pages load) — OR hit
//   `POST /api/metadata/refresh-all` once after restarting if you want
//   every title in the library re-fetched immediately in one shot instead
//   of waiting for each page to be visited. Either way: restart the server
//   (Node has to load the new code), then either browse normally or hit
//   refresh-all — metadata.json itself never needs to be touched by hand.
// v22: review ids removed from metadata (reviews live in reviews.json, see server/utils/media/reviewStore.js).
// v28: getMetadata now re-parses every file name with the current parser (the grouper's persisted `parsed` object was stale
//      after parser fixes, so old titles/types kept being used) and corrects the stale object in place.
// v27: anime typed as series: nameParser.js v13 adds anime signals (Japanese audio, fansub group) for episodic files; tmdb.js corrects
//      the type to "anime" when the matched TV record is Japanese animation. Cached entries kept the wrong type.
// v26: nameParser.js v12: "<title> Episode NN - <episode title> (tags)" → title / episode / episodeTitle; episode-title "(Part N)" is
//      no longer a movie part; "Eng-Jap" → en+ja dualAudio. Cached entries had "Episode NN - …" glued into the title.
// v25: nameParser.js v11: "<title>.<NN>.<episode title>.<tags>" (no SxxExx / dash) → title + episode + episodeTitle. Cached entries
//      for such files had the whole sentence as title and no episode.
// v23: matcher-only fix (no cached field changed): tmdb.js re-release qualifier guard ("Encore" / "Re-release" must agree between file and
//      TMDB title, alt titles can no longer attach the original to an Encore file) + nameParser.js trailing platform/IMAX tags.
//      hasTitleDrifted() cannot see matcher-only changes, so the version bump purges old (wrong / _notFound) entries.
// OMDb ratings update (NO PARSER_VERSION bump — deliberate): `seasonDetails` was removed from series output and
//      ratings.imdb / ratings.imdbVotes became partial-update fields. Existing entries are migrated IN PLACE
//      (seasonDetails stripped on load, IMDb values backfilled lazily in the background), so the cache is not purged.
//      Episode IMDb ratings are stored inside the existing "_season:<tmdbId>:<season>" cache entries (see the OMDb section below).
// v24: matcher-only fix (no cached field changed): tmdb.js title overlap ignores the connector "and" so a file name without "&"
//      ("Deadpool.Wolverine.2024") matches TMDB "Deadpool & Wolverine". hasTitleDrifted() cannot see this, so the bump purges stale _notFound entries.
const PARSER_VERSION = 28;

// _notFound entries expire after 7 days — prevents permanently cached misses
// from a bad API key or transient network failure blocking real lookups.
const NOT_FOUND_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// Season details TTL — 7 days. Season episode lists rarely change.
// Key format: "_season:<tmdbId>:<seasonNumber>" — the underscore + word prefix
// guarantees no collision with file IDs (which are base64url encoded paths).
const SEASON_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// Keys that are NOT file ids — skipped by purge/reconcile (they have their own TTL handling).
function isInternalKey(key) {
    return key.startsWith("_season:");
}

let store = new Map();
let dirty = false;
let saveTimer = null;
let storeLoaded = false;
// Single shared promise so concurrent calls to loadStore() all await the same
// in-flight read instead of spawning multiple parallel fs.readFile calls.
let _loadPromise = null;

// ─── Disk I/O ─────────────────────────────────────────────────────────────────

// PERF FIX: loadStore is now async — uses non-blocking fs.promises.readFile
// instead of fs.readFileSync. On large metadata.json files (100 MB+) this
// prevents the Node event loop from freezing during the disk read phase.
async function loadStore() {
    if (storeLoaded) return;
    if (_loadPromise) return _loadPromise;

    _loadPromise = (async () => {
        try {
            const raw = await fs.promises.readFile(STORE_FILE, "utf-8");
            const obj = JSON.parse(raw);
            store = new Map(Object.entries(obj));
            console.log(`[Metadata] Loaded ${store.size} cached entries`);
            migrateStore();
            console.log(`[OMDb] episode ratings ${isOmdbConfigured() ? "enabled" : "DISABLED (OMDB_API_KEY not set)"}`);
            storeLoaded = true;
        } catch (err) {
            if (err.code === "ENOENT") {
                // File doesn't exist yet — normal on first run
                store = new Map();
                console.log("[Metadata] No cache file found, starting fresh");
                storeLoaded = true;
            } else {
                // Parse error, permission issue, etc. — log and rethrow so caller knows
                console.error("[Metadata] Failed to load cache:", err.message);
                _loadPromise = null;
                throw err;
            }
        } finally {
            _loadPromise = null;
        }
    })();

    return _loadPromise;
}

// One-time, idempotent, in-place cleanup of old cache entries (runs on every load, does nothing once clean):
//   • removes the obsolete `seasonDetails` field from cached series/anime entries
// Nothing else is touched — no purge, no refetch.
function migrateStore() {
    let stripped = 0;
    for (const [key, entry] of store) {
        if (isInternalKey(key) || !entry || typeof entry !== "object") continue;
        if (Object.prototype.hasOwnProperty.call(entry, "seasonDetails")) {
            delete entry.seasonDetails;
            stripped++;
        }
    }
    if (stripped > 0) {
        console.log(`[Metadata] Migration: removed obsolete seasonDetails from ${stripped} cached entries`);
        scheduleSave();
    }
}

// PERF FIX: Wrap the CPU-bound JSON.stringify inside a setImmediate so the
// event loop gets exactly one tick to service pending I/O (streams, API
// requests) before we freeze it with serialization. This prevents the
// ~500 ms stutter that large libraries caused on every periodic save.
function yieldThenStringify(obj) {
    return new Promise((resolve) => {
        setImmediate(() => resolve(JSON.stringify(obj)));
    });
}

function scheduleSave() {
    dirty = true;
    if (saveTimer) return;
    saveTimer = setTimeout(async () => {
        saveTimer = null;
        if (!dirty) return;
        dirty = false;
        try {
            const obj = Object.fromEntries(store);
            const tmp = `${STORE_FILE}.tmp.${process.pid}.${Date.now()}`;
            const fd = await fs.promises.open(tmp, "w");
            try {
                // PERF FIX: Compact JSON + yield event loop via setImmediate
                // before the CPU-heavy stringify runs.
                const serialized = await yieldThenStringify(obj);
                await fd.writeFile(serialized, "utf-8");
                await fd.sync();
            } finally {
                await fd.close();
            }
            await fs.promises.rename(tmp, STORE_FILE);
        } catch (err) {
            console.error("[Metadata] Save failed:", err.message);
        }
    }, 2000);
}

// ─── Cache helpers ────────────────────────────────────────────────────────────

function isCacheValid(entry) {
    if (!entry) return false;
    if ((entry._parserVersion ?? 0) < PARSER_VERSION) return false;
    // v24: a result produced by the release-qualifier matcher is only valid for the current matcher revision. Checked here
    // so EVERY read path (getMetadata, getCached, startup purge) drops entries from older revisions, not just getMetadata.
    if (entry.releaseQualifier && entry._qualifierRev !== QUALIFIER_REV) return false;
    if (entry._notFound) {
        const age = Date.now() - new Date(entry._cachedAt).getTime();
        return age < NOT_FOUND_TTL_MS;
    }
    return true;
}

// Self-heal check: does the LIVE parsed title (from current nameParser output)
// differ from the title that was actually used to produce this cache entry?
// If yes, the parser changed behavior for this file since it was cached —
// treat the entry as stale regardless of _parserVersion/TTL. This is what
// lets a nameParser fix (e.g. site-prefix stripping) self-correct old
// _notFound entries without a manual global PARSER_VERSION bump.
// Entries written before v11 have no _sourceTitle and are simply skipped here
// (they fall back to the normal isCacheValid() path) — they gain a
// _sourceTitle the next time they're written and self-heal from then on.
function hasTitleDrifted(entry, liveTitle) {
    if (!entry || !entry._sourceTitle) return false;
    return entry._sourceTitle !== liveTitle;
}

// Returns the "added" date to persist — reuses an existing entry's date if
// one is already on record (even a stale/invalid one), otherwise stamps now.
// This guarantees "date" always reflects the FIRST time the file was ever
// seen by the server, not the last refresh/version-bump time.
function resolveAddedDate(fileId) {
    const existing = store.get(fileId);
    return existing?.date || new Date().toISOString();
}

async function getCached(fileId) {
    await loadStore();
    const entry = store.get(fileId);
    if (!entry || !isCacheValid(entry)) return null;
    return entry;
}

// v24: entries for files with a release qualifier ("Encore") are stamped with the matcher revision that produced them.
// hasTitleDrifted() cannot see matcher-only changes, and bumping PARSER_VERSION would purge the WHOLE library, so this
// re-checks ONLY qualifier files whose entry was written by an older revision (or before qualifiers existed).
// Bump QUALIFIER_REV when the qualifier matching logic changes again.
const QUALIFIER_REV = 4;

function needsQualifierRecheck(cached, parsed) {
    if (!cached || !parsed || !parsed.releaseQualifier) return false;
    return cached._qualifierRev !== QUALIFIER_REV;
}

function stampQualifierRev(fileId, parsed) {
    if (!parsed || !parsed.releaseQualifier) return;
    const entry = store.get(fileId);
    if (entry) entry._qualifierRev = QUALIFIER_REV; // already queued for save by setCache/setNotFound
}

// v24: a refresh that could not re-check a release (TMDB down) must not downgrade an earlier `evidence_found` for the SAME
// TMDB movie to `unverified`. Mutates `next` only in that case. Old entries without the field are simply ignored.
function preserveReleaseVerification(prev, next) {
    const before = prev && prev.releaseVerification;
    const after = next && next.releaseVerification;
    if (!before || !after) return next;
    if (before.status === "evidence_found" && after.status === "unverified" && after.reason === "lookup-failed" && prev.tmdbId === next.tmdbId) {
        next.releaseVerification = before;
    }
    return next;
}

// setCache(fileId, metadata, sourceTitle)
// sourceTitle = the parsed.title that produced this TMDB hit — stamped as
// _sourceTitle so future reads can detect parser-output drift (self-heal).
function setCache(fileId, metadata, sourceTitle) {
    // ── FIX: Do NOT persist the 'parsed' object into the cache ────────────────
    // parsed is internal parser data (episodes array, confidence score, codec,
    // resolution, languages, etc.) that is useful during enrichment but bloats
    // metadata.json and is re-generated on each request anyway.
    //
    // The stored entry contains only clean TMDB data:
    //   title, year, overview, poster, backdrop, genres, cast, trailer, ...
    const { parsed: _drop, seasonDetails: _dropSeason, ...cleanMetadata } = metadata;
    preserveReleaseVerification(store.get(fileId), cleanMetadata);
    // A failed / "N/A" OMDb answer must never blank a rating we already hold (see mergeRatings).
    cleanMetadata.ratings = mergeRatings(store.get(fileId)?.ratings ?? _ratingsStash.get(fileId), cleanMetadata.ratings);
    _ratingsStash.delete(fileId);

    const date = resolveAddedDate(fileId);

    store.set(fileId, {
        ...cleanMetadata,
        date,
        _sourceTitle: sourceTitle,
        _parserVersion: PARSER_VERSION,
        _cachedAt: new Date().toISOString(),
        _imdbCheckedAt: new Date().toISOString(),
    });
    scheduleSave();
}

// v12: dropped `_title` — was an exact duplicate of `_sourceTitle`, never
// read anywhere. `_sourceTitle` alone drives the drift/self-heal check.
function setNotFound(fileId, title) {
    const date = resolveAddedDate(fileId);

    store.set(fileId, {
        _notFound: true,
        _sourceTitle: title,
        date,
        _parserVersion: PARSER_VERSION,
        _cachedAt: new Date().toISOString(),
    });
    scheduleSave();
}

function invalidate(fileId) {
    stashRatings(fileId, store.get(fileId));
    store.delete(fileId);
    scheduleSave();
}

function invalidateAll() {
    // Keep what a refetch might fail to restore: ratings (stash) and OMDb episode data of season entries (stash → carried over by setCachedSeason).
    for (const [key, entry] of store) {
        if (key.startsWith("_season:")) {
            if (entry?._omdb) _omdbStash.set(key, entry);
        } else {
            stashRatings(key, entry);
        }
    }
    store.clear();
    _omdbVersion++;
    // storeLoaded stays true: resetting it made the next request re-read the OLD metadata.json from disk (the empty store
    // is only written 2 s later), silently undoing refresh-all.
    scheduleSave();
}

async function purgeStaleEntries() {
    await loadStore();
    if (store.size === 0) return;
    let purged = 0;
    for (const [key, value] of store) {
        // Season entries have their own TTL — skip here, getCachedSeason handles expiry
        if (isInternalKey(key)) continue;
        if (!isCacheValid(value)) {
            stashRatings(key, value);
            store.delete(key);
            purged++;
        }
    }
    if (purged > 0) {
        console.log(`[Metadata] Purged ${purged} stale entries (→ v${PARSER_VERSION})`);
        scheduleSave();
    }
}

// ─── Main entry ───────────────────────────────────────────────────────────────

// The grouper hands over a `parsed` object that was produced at scan time and may be persisted with the file index.
// After a parser fix that object is STALE (old title, old type, missing episode) and would keep feeding the old
// result into the lookup and into every section/grouping decision. So the name is always parsed again here with the
// current parser; when the fresh result differs, the stale object is corrected IN PLACE so the grouper (which holds the
// same object) and anything that persists it pick up the new title / type / season / episode as well.
const PARSED_SYNC_KEYS = ["title", "type", "year", "season", "episode", "episodeEnd", "episodes", "part", "languages", "dualAudio", "multiAudio", "releaseQualifier", "episodeTitle", "edition", "resolution", "source", "codec", "audio", "releaseGroup", "confidence", "isDeviceFile"];

function resolveParsed(file) {
    let fresh = null;
    try {
        fresh = parseFilename(file.name, file.path);
    } catch (err) {
        console.warn(`[Metadata] re-parse failed for ${file && file.id}: ${err.message}`);
    }
    const stale = file.parsed && typeof file.parsed === "object" && typeof file.parsed.title === "string" ? file.parsed : null;
    if (!fresh || typeof fresh.title !== "string") return stale || fresh;
    if (!stale) return fresh;

    const same = PARSED_SYNC_KEYS.every((k) => JSON.stringify(stale[k]) === JSON.stringify(fresh[k]));
    if (same) return stale;
    try {
        for (const k of PARSED_SYNC_KEYS) {
            if (fresh[k] === undefined) delete stale[k];
            else stale[k] = fresh[k];
        }
        if (fresh.titleCandidates) Object.defineProperty(stale, "titleCandidates", { value: fresh.titleCandidates, enumerable: false, writable: true, configurable: true });
        return stale;
    } catch {
        return fresh; // frozen / read-only object: use the fresh parse for this lookup
    }
}

/**
 * Given { id, name } returns enriched TMDB metadata (or null if no match).
 *
 * Cache behaviour:
 *   HIT  (valid version, not _notFound, title NOT drifted) → return immediately
 *   HIT  (_notFound, within TTL, title NOT drifted)        → return null immediately
 *   HIT  (_notFound, expired)                              → purge + re-fetch
 *   HIT  but title DRIFTED (parser output changed)         → purge + re-fetch (self-heal)
 *   MISS or stale version                                  → fetch from TMDB, cache result
 *
 * Network/auth errors are NOT cached — next request will retry TMDB.
 * Genuine "no result" responses ARE cached (for NOT_FOUND_TTL_MS).
 *
 * "date" field: always the ISO timestamp of the FIRST time this file was
 * ever cached — i.e. the "added to server" date. Survives version bumps
 * and refreshes because resolveAddedDate() carries it forward.
 *
 * "_sourceTitle" field: the parsed.title used to produce the cache entry.
 * Compared against the live parse on every call — a mismatch (parser fix
 * changed the output title for this file) invalidates the entry even if
 * _parserVersion/TTL still say it's valid. This is what makes a nameParser
 * fix self-heal old bad cache entries (e.g. stale _notFound from garbage
 * titles) without requiring a manual PARSER_VERSION bump.
 */
async function getMetadata(file) {
    await loadStore();

    // Parse up-front — needed both for the TMDB lookup AND the drift check.
    // Prefer the grouper's already-parsed object (it was parsed WITH the folder path); otherwise parse here with the path.
    const parsed = resolveParsed(file);

    const cached = store.get(file.id);
    const driftedStale = hasTitleDrifted(cached, parsed.title);
    const qualifierStale = needsQualifierRecheck(cached, parsed);

    if (cached && isCacheValid(cached) && !driftedStale && !qualifierStale) {
        if (cached._notFound) return null;
        if (needsImdbRefresh(cached)) queueImdbRefresh(file.id); // background, never awaited
        return cached;
    }

    if (driftedStale) {
        console.log(`[Metadata] Self-heal: source title changed "${cached._sourceTitle}" → "${parsed.title}" for ${file.id} — re-fetching`);
    }

    if (qualifierStale && !driftedStale) {
        console.log(`[Metadata] Re-check: release qualifier "${parsed.releaseQualifier}" file ${file.id} — entry predates qualifier matching`);
    }

    // Stale, missing, or drifted — re-fetch
    console.log(
        `[Metadata] Fetching: "${parsed.title}"` +
            ` type=${parsed.type}` +
            (parsed.year ? ` year=${parsed.year}` : "") +
            (parsed.season != null ? ` S${String(parsed.season).padStart(2, "0")}` : "") +
            (parsed.part != null ? ` Part ${parsed.part}` : "") +
            (parsed.releaseQualifier ? ` qualifier=${parsed.releaseQualifier}` : ""),
    );

    let metadata;
    try {
        metadata = await lookupMetadata(parsed);
    } catch (err) {
        // Network / auth errors: log but DO NOT cache as _notFound.
        // The next request will try again.
        console.error(`[Metadata] TMDB error for "${parsed.title}": ${err.message}`);
        return null;
    }

    if (!metadata) {
        // Genuine "no result from TMDB" — cache it so we don't hammer the API
        setNotFound(file.id, parsed.title);
        stampQualifierRev(file.id, parsed);
        return null;
    }

    // Keep the parsed type in step with the matched record so every consumer files it in the same section.
    if (metadata.type === "anime" && parsed && parsed.type !== "anime") {
        try {
            parsed.type = "anime";
        } catch {
            /* frozen object: the stored metadata still carries the right type */
        }
    }

    // Store clean TMDB data (no 'parsed' internals) + date + sourceTitle
    setCache(file.id, metadata, parsed.title);
    stampQualifierRev(file.id, parsed);
    return store.get(file.id); // return the stored version (without parsed)
}

// ─── Orphaned entry cleanup ───────────────────────────────────────────────────

/**
 * reconcile(activeFileIds)
 *
 * Removes metadata entries whose fileId is no longer present in the active
 * fileIndex. Call this after a library folder is deleted.
 *
 * @param {Set<string>|Map<string,*>} activeFileIds - Set or Map of active IDs
 */
async function reconcile(activeFileIds) {
    await loadStore();
    if (store.size === 0) return;

    let removed = 0;
    for (const key of store.keys()) {
        // Skip internal season cache entries — they are NOT indexed by fileId
        if (isInternalKey(key)) continue;

        // hasOwnProperty-safe check — supports both Set and Map
        const isActive = activeFileIds instanceof Set ? activeFileIds.has(key) : activeFileIds.has(key);

        if (!isActive) {
            store.delete(key);
            removed++;
        }
    }

    if (removed > 0) {
        console.log(`[Metadata] Reconcile: removed ${removed} orphaned entries`);
        scheduleSave();
    } else {
        console.log(`[Metadata] Reconcile: no orphaned entries found`);
    }
}

// ─── Season-level cache ───────────────────────────────────────────────────────

/**
 * getCachedSeason(tmdbId, seasonNumber)
 *
 * Returns cached season detail object, or null if missing / expired.
 * Season data is stored in the same metadata.json under key
 * "_season:<tmdbId>:<seasonNumber>".
 */
async function getCachedSeason(tmdbId, seasonNumber) {
    await loadStore();
    const key = `_season:${tmdbId}:${seasonNumber}`;
    const entry = store.get(key);
    if (!entry) return null;
    const age = Date.now() - new Date(entry._cachedAt).getTime();
    if (age > SEASON_TTL_MS) {
        if (entry._omdb) _omdbStash.set(key, entry); // OMDb episode data survives the TMDB season refetch (see setCachedSeason)
        store.delete(key);
        scheduleSave(); // persist deletion so expired entry not reloaded on restart
        return null;
    }
    const { _cachedAt: _, ...data } = entry;
    return data;
}

/**
 * setCachedSeason(tmdbId, seasonNumber, data)
 *
 * Persists season detail into the store. Called after a successful
 * getSeasonDetails() TMDB fetch.
 */
async function setCachedSeason(tmdbId, seasonNumber, data) {
    await loadStore();
    const key = `_season:${tmdbId}:${seasonNumber}`;
    // A fresh TMDB season must not wipe the OMDb episode ratings / season average already stored in this entry.
    const prev = store.get(key) ?? _omdbStash.get(key);
    _omdbStash.delete(key);
    store.set(key, carryOmdb(prev, { ...data, _cachedAt: new Date().toISOString() }));
    scheduleSave();
}

// ─── OMDb: IMDb ratings (title level) ────────────────────────────────────────
// ratings.imdb / ratings.imdbVotes are the ONLY fields OMDb updates here. tmdb, tmdbVotes, rottenTomatoes and
// metascore are never touched by a refresh. Invalid answers ("N/A", errors, limits, timeouts) change nothing.

const OMDB_RATING_TTL_MS = Math.max(1, parseFloat(process.env.OMDB_RATING_TTL_DAYS || "30")) * 86_400_000; // re-check a valid rating
const OMDB_RETRY_MS = 24 * 3_600_000; // re-try a missing rating
const OMDB_CONCURRENCY = Math.max(1, parseInt(process.env.OMDB_CONCURRENCY || "3", 10));

const isValidImdb = (v) => typeof v === "number" && Number.isFinite(v) && v > 0 && v <= 10;

// Ratings merge used by setCache: take the NEW ratings, but any field that came back null/undefined keeps its old value.
// Valid cached IMDb values therefore survive a failed OMDb call during a refetch; nothing is ever replaced by null/0.
function mergeRatings(prev, next) {
    if (!next || typeof next !== "object") return prev && typeof prev === "object" ? { ...prev } : next;
    if (!prev || typeof prev !== "object") return next;
    const out = { ...next };
    for (const [k, v] of Object.entries(prev)) {
        if ((out[k] === null || out[k] === undefined) && v !== null && v !== undefined) out[k] = v;
    }
    return out;
}

// Ratings of entries that are about to be deleted (manual refresh / version purge) so the refetch can fall back on them.
const _ratingsStash = new Map();
function stashRatings(fileId, entry) {
    if (entry && !entry._notFound && entry.ratings && typeof entry.ratings === "object") _ratingsStash.set(fileId, entry.ratings);
}

function needsImdbRefresh(entry) {
    if (!entry || entry._notFound || !entry.imdbId || !isOmdbConfigured() || isOmdbPaused()) return false;
    const checked = Date.parse(entry._imdbCheckedAt || entry._cachedAt) || 0;
    const age = Date.now() - checked;
    return age > (isValidImdb(entry.ratings?.imdb) ? OMDB_RATING_TTL_MS : OMDB_RETRY_MS);
}

// ── tiny shared background queue (OMDb title jobs + season jobs) ──────────────
const _jobs = [];
const _queued = new Set(); // dedupe keys
const _backoff = new Map(); // key → timestamp before which a failed job is not retried
let _running = 0;
const BACKOFF_MS = 10 * 60_000;

function enqueue(key, fn, front = false) {
    if (_queued.has(key) || (_backoff.get(key) ?? 0) > Date.now()) return;
    _queued.add(key);
    if (front)
        _jobs.unshift({ key, fn }); // season (episode-rating) jobs run before bulk title refreshes
    else _jobs.push({ key, fn });
    setImmediate(pump);
}

function pump() {
    while (_running < OMDB_CONCURRENCY && _jobs.length) {
        const job = _jobs.shift();
        _running++;
        Promise.resolve()
            .then(job.fn)
            .catch((err) => console.error(`[OMDb] job ${job.key} failed:`, err.message))
            .finally(() => {
                _queued.delete(job.key);
                _running--;
                if (_jobs.length) setImmediate(pump);
            });
    }
}

function queueImdbRefresh(fileId) {
    enqueue(`imdb:${fileId}`, async () => {
        const entry = store.get(fileId);
        if (!entry || entry._notFound || !entry.imdbId) return;
        const r = await fetchOmdbRatings(entry.imdbId);
        if (r.status === "error" || r.status === "limit") {
            _backoff.set(`imdb:${fileId}`, Date.now() + BACKOFF_MS);
            return;
        }
        const next = { ...(entry.ratings || {}) };
        if (r.status === "ok") {
            if (isValidImdb(r.imdbRating)) next.imdb = r.imdbRating;
            if (r.imdbVotes) next.imdbVotes = r.imdbVotes;
        }
        entry.ratings = next; // partial update — tmdb / rottenTomatoes / metascore keys carried over untouched
        entry._imdbCheckedAt = new Date().toISOString(); // "checked" even when OMDb had nothing → no hammering
        scheduleSave();
    });
}

// ─── OMDb: episode IMDb ratings (stored INSIDE the existing season cache entries) ───────────
// The existing season cache entry  "_season:<tmdbId>:<season>"  (TMDB season details, read by grouper.js) gets:
//   rating               → season average = mean of the valid OMDb episode imdbRatings, 1 decimal, null if none
//   episodes[].rating    → OMDb imdbRating  (null when OMDb has none — never a TMDB value, never 0)
//   episodes[].imdbVotes → OMDb imdbVotes   (string, e.g. "52000")
//   episodes[].tmdbRating→ the original TMDB episode rating, kept so the page can offer an IMDb / TMDB switch
//   _omdb                → bookkeeping { imdbId, status: "ok"|"empty", complete, at, extra[] }  (extra = OMDb episodes TMDB does not list)
// Episodes are matched by EPISODE NUMBER inside the season. No separate rating structure exists.
// Fetch = 1 request for the season list (ratings + episode imdbIDs) + 1 request per episode for imdbVotes
// (OMDb's season list has no votes). Episode requests run with limited concurrency; one failing episode never stops
// the others. Set OMDB_EPISODE_VOTES=0 to skip the per-episode calls (ratings + averages only, no votes).

const OMDB_EPISODE_TTL_MS = Math.max(1, parseFloat(process.env.OMDB_EPISODE_TTL_DAYS || "14")) * 86_400_000;
const OMDB_EMPTY_TTL_MS = 3 * 86_400_000; // OMDb has no such season → look again in 3 days
const OMDB_PARTIAL_TTL_MS = 30 * 60_000; // some episode calls failed → fill the gaps in 30 minutes
const OMDB_EPISODE_CONCURRENCY = Math.max(1, parseInt(process.env.OMDB_EPISODE_CONCURRENCY || "4", 10));
const OMDB_EPISODE_VOTES = process.env.OMDB_EPISODE_VOTES !== "0";

// Bumped whenever OMDb episode data changes, so memoised overlays are rebuilt.
let _omdbVersion = 0;

const _seasonStoreKey = (tmdbId, season) => `_season:${tmdbId}:${season}`;
const _omdbStash = new Map(); // season key → entry whose OMDb data must survive a TMDB season refetch

// Season average: arithmetic mean of the VALID episode ratings, 1 decimal, null when there are none. No TMDB values.
function averageRating(episodes) {
    const vals = (episodes || []).map((e) => e.rating).filter(isValidImdb);
    if (!vals.length) return null;
    return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
}

function omdbSeasonFresh(entry) {
    const o = entry?._omdb;
    if (!o) return false;
    const age = Date.now() - (Date.parse(o.at) || 0);
    const ttl = o.status === "empty" ? OMDB_EMPTY_TTL_MS : o.complete === false ? OMDB_PARTIAL_TTL_MS : OMDB_EPISODE_TTL_MS;
    return age < ttl;
}

// Carries OMDb data from a previous season entry onto a freshly fetched TMDB season (matched by episode number).
function carryOmdb(prev, next) {
    const o = prev?._omdb;
    if (!o) return next;
    const byNum = new Map((prev.episodes || []).map((e) => [e.episode, e]));
    return {
        ...next,
        rating: prev.rating ?? null,
        _omdb: o,
        episodes: (next.episodes || []).map((ep) => {
            const p = byNum.get(ep.episode);
            // ep.rating is the fresh TMDB value here → keep it as tmdbRating; the OMDb value carries over as `rating`
            return { ...ep, tmdbRating: isValidImdb(ep.rating) ? ep.rating : null, rating: p?.rating ?? null, imdbVotes: p?.imdbVotes ?? null };
        }),
    };
}

// Writes OMDb results into the season entry. omdbEps: [{ episode, rating, imdbVotes }]
function writeOmdbSeason(key, imdbId, omdbEps, status, complete) {
    const cur = store.get(key);
    if (!cur) return;
    const byNum = new Map(omdbEps.map((e) => [e.episode, e]));
    const tmdbNums = new Set((cur.episodes || []).map((e) => e.episode));
    store.set(key, {
        ...cur,
        rating: averageRating(omdbEps),
        episodes: (cur.episodes || []).map((ep) => {
            const o = byNum.get(ep.episode);
            // First OMDb write: ep.rating is still the TMDB value → keep it as tmdbRating.
            // An entry that already holds OMDb data has its IMDb value in ep.rating — never copy that into tmdbRating
            // (a missing tmdbRating there is filled from TMDB by refreshTmdbEpisodeRatings below).
            const tmdbRating = "tmdbRating" in ep ? ep.tmdbRating : cur._omdb ? undefined : isValidImdb(ep.rating) ? ep.rating : null;
            const next = { ...ep, rating: o?.rating ?? null, imdbVotes: o?.imdbVotes ?? null };
            if (tmdbRating !== undefined) next.tmdbRating = tmdbRating;
            return next;
        }),
        _omdb: {
            imdbId,
            status,
            complete,
            at: new Date().toISOString(),
            extra: omdbEps.filter((e) => !tmdbNums.has(e.episode)).map((e) => ({ episode: e.episode, rating: e.rating ?? null, imdbVotes: e.imdbVotes ?? null })),
        },
    });
    _omdbVersion++;
}

async function refreshOmdbSeason(imdbId, tmdbId, season) {
    const key = _seasonStoreKey(tmdbId, season);
    const entry = store.get(key);
    if (!entry) {
        console.log(`[OMDb] season ${imdbId} S${season}: no TMDB season entry yet — skipped`);
        return;
    }

    const list = await fetchOmdbSeason(imdbId, season);
    console.log(`[OMDb] season ${imdbId} S${season}: list ${list.status}${list.status === "ok" ? ` (${list.episodes.length} episodes)` : ""}`);
    if (list.status === "error" || list.status === "limit") {
        _backoff.set(`season:${key}`, Date.now() + BACKOFF_MS); // keep whatever we already had
        return;
    }
    if (list.status === "invalid" || !list.episodes.length) {
        // OMDb has nothing for this season. Never wipe good older data because of an "empty" answer.
        if (entry._omdb?.status === "ok") entry._omdb = { ...entry._omdb, at: new Date().toISOString() };
        else writeOmdbSeason(key, imdbId, [], "empty", true);
        scheduleSave();
        return;
    }

    // A partial retry only re-requests the votes that are still missing.
    const known = new Map();
    if (entry._omdb?.complete === false) for (const e of entry.episodes || []) if (e.imdbVotes) known.set(e.episode, e.imdbVotes);
    const omdbEps = list.episodes.map((e) => ({ episode: e.episode, rating: e.rating, imdbId: e.imdbId, imdbVotes: known.get(e.episode) || null }));

    // Ratings + average are written NOW (the grid can render immediately); votes are filled in right after.
    writeOmdbSeason(key, imdbId, omdbEps, "ok", !OMDB_EPISODE_VOTES);
    scheduleSave();

    let complete = true;
    if (OMDB_EPISODE_VOTES) {
        const todo = omdbEps.filter((e) => e.imdbId && !e.imdbVotes);
        let next = 0;
        const worker = async () => {
            while (next < todo.length) {
                const ep = todo[next++];
                const r = await fetchOmdbEpisodeVotes(ep.imdbId, { seriesImdbId: imdbId, season, episode: ep.episode });
                if (r.status === "ok") {
                    if (r.imdbVotes) ep.imdbVotes = r.imdbVotes;
                    if (ep.rating == null && r.rating != null) ep.rating = r.rating; // list had no rating, episode page does
                } else if (r.status === "error" || r.status === "limit") {
                    complete = false; // retried later; this episode simply has no votes yet
                    if (r.status === "limit") break;
                }
            }
        };
        await Promise.all(Array.from({ length: Math.min(OMDB_EPISODE_CONCURRENCY, todo.length) }, worker));
    }

    writeOmdbSeason(key, imdbId, omdbEps, "ok", complete);
    scheduleSave();
    console.log(
        `[OMDb] season ${imdbId} S${season}: stored avg=${averageRating(omdbEps)} votes ${omdbEps.filter((e) => e.imdbVotes).length}/${omdbEps.length}${complete ? "" : " (incomplete, retry later)"}`,
    );
}

function queueOmdbSeason(imdbId, tmdbId, season) {
    if (!isOmdbConfigured() || isOmdbPaused()) return;
    enqueue(`season:${_seasonStoreKey(tmdbId, season)}`, () => refreshOmdbSeason(imdbId, tmdbId, season), true);
}

// Marks stored OMDb episode data stale (values stay visible, refreshed in the background on next use).
// No argument = every series; otherwise only that series. Used by the metadata refresh endpoints.
function markOmdbSeasonsStale(imdbId) {
    let n = 0;
    for (const [key, entry] of store) {
        if (!key.startsWith("_season:") || !entry?._omdb) continue;
        if (imdbId && entry._omdb.imdbId !== imdbId) continue;
        entry._omdb = { ...entry._omdb, at: new Date(0).toISOString() };
        _backoff.delete(`season:${key}`);
        n++;
    }
    if (n) {
        _omdbVersion++;
        scheduleSave();
    }
    return n;
}

// ── TMDB episode ratings (the second source of the page's IMDb ⇄ TMDB switch) ──────────────────
// IMDb values come from OMDb (above) and are never touched here. TMDB values are the original TMDB episode ratings,
// kept in episodes[].tmdbRating. Season entries written before that field existed (OMDb had already replaced the TMDB
// value in `rating`) are filled once from TMDB — an ordinary getSeasonDetails() call, no OMDb request involved.
function needsTmdbBackfill(entry) {
    return Boolean(entry?._omdb) && (entry.episodes || []).some((ep) => !("tmdbRating" in ep));
}

async function refreshTmdbEpisodeRatings(tmdbId, season) {
    const key = _seasonStoreKey(tmdbId, season);
    if (!store.get(key)) return;
    let details;
    try {
        details = await getSeasonDetails(tmdbId, Number(season));
    } catch (err) {
        console.warn(`[Metadata] TMDB episode ratings for ${tmdbId} S${season} failed: ${err.message}`);
        _backoff.set(`tmdb:${key}`, Date.now() + BACKOFF_MS);
        return;
    }
    const cur = store.get(key); // may have changed while waiting
    if (!cur || !details || !Array.isArray(details.episodes)) return;
    const byNum = new Map(details.episodes.map((e) => [e.episode, isValidImdb(e.rating) ? e.rating : null]));
    store.set(key, { ...cur, episodes: (cur.episodes || []).map((ep) => ("tmdbRating" in ep ? ep : { ...ep, tmdbRating: byNum.get(ep.episode) ?? null })) });
    _omdbVersion++;
    scheduleSave();
    console.log(`[Metadata] TMDB episode ratings stored for ${tmdbId} S${season}`);
}

// Read-time overlay — exposes the stored OMDb data in the API shape without touching grouper.js:
//   seasons[n].rating            = season average (null when none; key ABSENT = OMDb data not loaded yet)
//   seasons[n].episodes[].rating = OMDb imdbRating (null when none — never a TMDB value, never 0)
//   seasons[n].episodes[].imdbVotes
//   seasons[n].tmdbRating / seasons[n].episodes[].tmdbRating = the original TMDB values (average / per episode), for the page's IMDb ⇄ TMDB switch
// Matched by EPISODE NUMBER; every other season / episode property is carried over. Pure in-memory read — anything
// missing or stale is queued for a background fetch (never awaited), the next request picks it up. Memoised per group.
const _overlayMemo = new WeakMap();
const _loggedPaused = new Set();

function applyOmdbEpisodeRatings(groups) {
    if (!Array.isArray(groups) || !storeLoaded || !isOmdbConfigured()) return groups;
    return groups.map((g) => {
        const imdbId = g?.metadata?.imdbId;
        const tmdbId = g?.metadata?.tmdbId;
        if (!imdbId || !tmdbId || !g.seasons) return g;
        const memo = _overlayMemo.get(g);
        let out = memo && memo.v === _omdbVersion ? memo.out : null;

        if (!out) {
            const seasons = {};
            for (const [num, season] of Object.entries(g.seasons)) {
                const entry = store.get(_seasonStoreKey(tmdbId, num));
                const tmdbList = entry?.episodes || [];
                if (!entry?._omdb) {
                    // OMDb data not loaded yet: TMDB ratings must never show as IMDb ratings in the meantime.
                    // The season keeps NO `rating` key (= "not loaded"); its episodes just have no IMDb rating yet.
                    // tmdbRating (the original TMDB value, for the IMDb / TMDB switch) is still exposed.
                    const tmdbByNum = new Map(tmdbList.map((e) => [e.episode, isValidImdb(e.rating) ? e.rating : null]));
                    seasons[num] = {
                        ...season,
                        tmdbRating: averageRating(tmdbList.map((e) => ({ rating: e.rating }))),
                        episodes: (season.episodes || []).map((ep) => ({ ...ep, rating: null, imdbVotes: null, tmdbRating: tmdbByNum.get(ep.episode) ?? null })),
                    };
                    continue;
                }
                const byNum = new Map([...tmdbList, ...(entry._omdb.extra || [])].map((e) => [e.episode, e]));
                seasons[num] = {
                    ...season,
                    rating: entry.rating ?? null,
                    tmdbRating: averageRating(tmdbList.map((e) => ({ rating: e.tmdbRating }))),
                    episodes: (season.episodes || []).map((ep) => {
                        const o = ep.episode != null ? byNum.get(ep.episode) : null;
                        return { ...ep, rating: o?.rating ?? null, imdbVotes: o?.imdbVotes ?? null, tmdbRating: o?.tmdbRating ?? null };
                    }),
                };
            }
            out = { ...g, seasons };
            _overlayMemo.set(g, { v: _omdbVersion, out });
        }

        // Queue work for seasons whose OMDb data is missing or stale (cheap sync checks).
        for (const num of Object.keys(g.seasons)) {
            const entry = store.get(_seasonStoreKey(tmdbId, num));
            if (!entry) continue; // TMDB season not cached yet (grouper creates it)
            if (needsTmdbBackfill(entry)) enqueue(`tmdb:${_seasonStoreKey(tmdbId, num)}`, () => refreshTmdbEpisodeRatings(tmdbId, num), true);
            if (!omdbSeasonFresh(entry)) {
                if (isOmdbPaused() && !_loggedPaused.has(imdbId)) {
                    _loggedPaused.add(imdbId);
                    console.warn(`[OMDb] episode ratings for ${imdbId} waiting: OMDb requests are paused (limit/budget)`);
                }
                queueOmdbSeason(imdbId, tmdbId, Number(num));
            }
        }
        return out;
    });
}

module.exports = {
    getMetadata,
    getCached,
    setCache,
    invalidate,
    invalidateAll,
    purgeStaleEntries,
    reconcile,
    getCachedSeason,
    setCachedSeason,
    preserveReleaseVerification, // v24 (exported for tests)
    needsQualifierRecheck, // v24 (exported for tests)
    isCacheValid, // v24 (exported for tests)
    // OMDb ratings
    applyOmdbEpisodeRatings,
    markOmdbSeasonsStale,
    mergeRatings, // (exported for tests)
    averageRating, // (exported for tests)
    _internals: { store: () => store, refreshOmdbSeason, queueImdbRefresh, needsImdbRefresh, migrateStore, loadStore }, // (tests only)
};
