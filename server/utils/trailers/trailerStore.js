"use strict";

const fs = require("fs");
const path = require("path");

// Standalone JSON store, deliberately separate from metadata.json — the
// user asked for trailer data to live in its own file, and it has its own
// TTL/shape (two cache blobs, not per-fileId entries), so it doesn't belong
// bolted onto metadataStore.js's schema/PARSER_VERSION machinery.
const STORE_FILE = path.join(__dirname, "..", "..", "data", "media", "trailers.json");

// { discover: { generatedAt, companyIds, items } | null,
//   library:  { generatedAt, items } | null }
let store = { discover: null, library: null };
let loaded = false;
let loadPromise = null;

async function loadStore() {
    if (loaded) return;
    if (loadPromise) return loadPromise;

    loadPromise = (async () => {
        try {
            const raw = await fs.promises.readFile(STORE_FILE, "utf-8");
            store = JSON.parse(raw);
            if (!store || typeof store !== "object") store = { discover: null, library: null };
            console.log(`[Trailers] Loaded cache (discover=${store.discover ? store.discover.items.length : 0}, library=${store.library ? store.library.items.length : 0})`);
        } catch (err) {
            if (err.code !== "ENOENT") console.error("[Trailers] Failed to load cache:", err.message);
            store = { discover: null, library: null };
        } finally {
            loaded = true;
            loadPromise = null;
        }
    })();

    return loadPromise;
}

// Same atomic write pattern as metadataStore.js / libraryController.js
// (temp file → fsync → rename) — no torn writes if the process dies mid-save.
// Saves run one after another (a queue), and each uses its own temp file name: two saves started in the same millisecond used to share
// one temp file — the first rename moved it and the second failed with "ENOENT … rename".
let _persistChain = Promise.resolve();
let _persistSeq = 0;
function persist() {
    _persistChain = _persistChain.then(writeStore, writeStore);
    return _persistChain;
}
async function writeStore() {
    const tmp = `${STORE_FILE}.tmp.${process.pid}.${Date.now()}.${++_persistSeq}`;
    try {
        await fs.promises.mkdir(path.dirname(STORE_FILE), { recursive: true });
        const fd = await fs.promises.open(tmp, "w");
        try {
            await fd.writeFile(JSON.stringify(store, null, 2), "utf-8");
            await fd.sync();
        } finally {
            await fd.close();
        }
        await fs.promises.rename(tmp, STORE_FILE);
        console.log(`[Trailers] Saved cache to ${STORE_FILE}`);
    } catch (err) {
        console.error("[Trailers] Save failed:", err.message);
        fs.promises.rm(tmp, { force: true }).catch(() => {});
    }
}

const EMPTY_RETRY_MS = 10 * 60 * 1000;
const LIBRARY_TTL_MS = 6 * 60 * 60 * 1000;

// ─── Discover cache (new titles from your studios, not yet in library) ────────

async function getDiscoverCache(ttlMs) {
    await loadStore();
    const entry = store.discover;
    if (!entry) return null;
    const age = Date.now() - new Date(entry.generatedAt).getTime();
    if (age > ttlMs) return null;
    // An EMPTY list is not "fresh for 3 days": it was usually built before the library existed / was enriched. Look again after 10 minutes.
    if (!entry.items?.length && age > EMPTY_RETRY_MS) return null;
    return entry;
}

async function setDiscoverCache(items, companyIds) {
    await loadStore();
    store.discover = { generatedAt: new Date().toISOString(), companyIds, items };
    await persist();
}

// ─── Library cache (trailers for stuff you already own) ───────────────────────
// No TTL check here — buildLibraryIndex() only re-derives it on an explicit
// refresh (see trailerController.refreshTrailers) or when nothing is cached
// yet, since it's a read-through of metadata.json's own already-TTL'd data.

async function getLibraryCache() {
    await loadStore();
    const entry = store.library;
    if (!entry) return null;
    // Rebuilt (a read of metadata that is already cached — no TMDB calls) when empty, or older than 6 h, so newly added / newly enriched
    // titles show up without anyone pressing "refresh".
    const age = Date.now() - new Date(entry.generatedAt).getTime();
    if (!entry.items?.length && age > EMPTY_RETRY_MS) return null;
    if (age > LIBRARY_TTL_MS) return null;
    return entry;
}

async function setLibraryCache(items) {
    await loadStore();
    store.library = { generatedAt: new Date().toISOString(), items };
    await persist();
}

async function invalidateAll() {
    await loadStore();
    store = { discover: null, library: null };
    await persist();
}

module.exports = { getDiscoverCache, setDiscoverCache, getLibraryCache, setLibraryCache, invalidateAll };
