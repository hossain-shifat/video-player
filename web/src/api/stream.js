/**
 * stream.js — FLUX Web API (web/src/api/stream.js)
 *
 * Every /stream/* route is protected server-side (verified e-mail + admin approval + active access).
 * resolvePlayback() first asks POST /stream/start/:id for a stream token (this is where a pending
 * user is told "approval required"), then talks to the stream routes.
 */

import { axiosInstance, getAuthToken, setStreamToken, getStreamToken, withStreamToken } from "./client";
import { getApiBase, isApiUrl } from "./connection";
import { rewritePath } from "./endpoints";

// Backend address comes from connection.js (auto-discovered) — read at call time, never captured at import.
const base = () => getApiBase();
const CLIENT_ID_KEY = "flux_client_id";

// ─── Auth for stream requests made with plain fetch() ─────────────────────────
// PlayerPage/VideoCore/subtitle code calls fetch() on /stream/* URLs directly. Rather than touch every
// call site, one wrapper adds the credentials the server needs:
//   - Authorization (fresh access JWT — refreshed by startStream below) on video/start/transcode/mediainfo
//   - X-Flux-Stream-Token on subtitle requests (4 h token, survives access-JWT expiry)
// HLS manifest/segment/ping/stop requests are deliberately left alone: they are authorised by the
// HLS session the server tied to this account when playback started.
const PROTECTED_FETCH = /\/stream\/(video|start|transcode|mediainfo)\//;
const SUBTITLE_FETCH = /\/stream\/subtitle\//;
let _fetchPatched = false;
function installStreamFetchAuth() {
    if (_fetchPatched || typeof window === "undefined" || typeof window.fetch !== "function") return;
    _fetchPatched = true;
    const original = window.fetch.bind(window);
    window.fetch = (input, init = {}) => {
        const url = typeof input === "string" ? input : input?.url || "";
        const ours = isApiUrl(url) || url.startsWith("/stream/");
        if (ours && (PROTECTED_FETCH.test(url) || SUBTITLE_FETCH.test(url))) {
            const headers = new Headers(init.headers || (typeof input !== "string" ? input.headers : undefined));
            if (PROTECTED_FETCH.test(url)) {
                const jwt = getAuthToken();
                if (jwt && !headers.has("Authorization")) headers.set("Authorization", `Bearer ${jwt}`);
            } else {
                const st = getStreamToken();
                if (st && !headers.has("X-Flux-Stream-Token")) headers.set("X-Flux-Stream-Token", st);
                else if (!st && !headers.has("Authorization")) {
                    // No stream token yet (playback not started / token cleared): the server also accepts the access JWT,
                    // so the request is still authorised instead of silently coming back as a 401 → "zero cues".
                    const jwt = getAuthToken();
                    if (jwt) headers.set("Authorization", `Bearer ${jwt}`);
                }
            }
            const req = original(input, { ...init, headers, credentials: init.credentials || "include" });
            if (SUBTITLE_FETCH.test(url)) {
                // The subtitle renderer reads ANY answer as subtitle text, so a 401/403/404 looks like "no cues" and shows nothing.
                // Make that visible in the browser console (the Response itself is passed on untouched).
                req.then((r) => {
                    if (!r.ok) console.warn(`[Subtitle] request failed: HTTP ${r.status} — ${url.slice(-70)} (stream token: ${getStreamToken() ? "sent" : "MISSING"})`);
                }).catch((err) => console.warn("[Subtitle] request error:", err?.message || err));
            }
            return req;
        }
        return original(input, init);
    };
}
installStreamFetchAuth();

// ─── Start stream (authorization checkpoint) ──────────────────────────────────
/**
 * POST /stream/start/:id — succeeds only for a verified, APPROVED account with access to this media.
 * Pending users get 403 { code: "PENDING_APPROVAL" } (err.apiCode) and no token/cookie is issued.
 * Also refreshes the access JWT if it expired (axios interceptor), so later fetches carry a valid one.
 */
export async function startStream(mediaId) {
    const res = await axiosInstance.post(`/stream/start/${encodeURIComponent(mediaId)}`);
    setStreamToken(res.data?.streamToken || null);
    return res.data;
}

// ─── Share links (short URLs for VLC / MX Player / mpv …) ────────────────────────────────────────────────────
/**
 * POST /stream/share/:id → { code, title, expiresAt, urls: { direct, hls } }
 *   direct  http://host/s/<code>/<Title>.mkv   raw file, Range support — plays anything VLC/MX can play, no transcode
 *   hls     http://host/s/<code>/h/stream.m3u8  HLS (the server transcodes on first request)
 * Creating a link does NOT start a transcode and does not touch the active playback session.
 */
export async function createShareLink(mediaId, { ttlHours } = {}) {
    const res = await axiosInstance.post(`/stream/share/${encodeURIComponent(mediaId)}`, ttlHours ? { ttlHours } : {});
    return res.data;
}
export async function listShareLinks() {
    const res = await axiosInstance.get("/stream/share");
    return res.data?.shares || [];
}
export async function revokeShareLink(code) {
    await axiosInstance.delete(`/stream/share/${encodeURIComponent(code)}`);
}

// ─── Client ID ────────────────────────────────────────────────────────────────

export function getOrCreateClientId() {
    try {
        let id = localStorage.getItem(CLIENT_ID_KEY);
        if (!id) {
            id = `web_${Math.random().toString(36).slice(2, 12)}_${Date.now().toString(36)}`;
            localStorage.setItem(CLIENT_ID_KEY, id);
        }
        return id;
    } catch {
        return "web_anonymous";
    }
}

// ─── Resolve playback ─────────────────────────────────────────────────────────
/**
 * resolvePlayback — main entry for PlayerPage.
 *
 * Calls GET /stream/video/:id?info=1 which:
 *   1. Probes file with ffprobe
 *   2. Decides direct/HLS based on codec + container
 *   3. For HLS: starts transcoder session, waits for manifest
 *   4. Returns stream URL
 *
 * @param {string} mediaId
 * @param {object} opts - { seekSec, quality, forceTranscode, maxHeight }
 * @returns {Promise<PlaybackInfo>}
 */
export async function resolvePlayback(mediaId, opts = {}) {
    const clientId = getOrCreateClientId();

    const started = await startStream(mediaId); // throws with err.apiCode === "PENDING_APPROVAL" etc. when not allowed
    const streamToken = started?.streamToken || null;

    const qs = new URLSearchParams({ info: "1" });
    if (opts.seekSec > 0) qs.set("t", String(opts.seekSec));
    if (opts.quality) qs.set("quality", opts.quality);
    if (opts.forceTranscode) qs.set("transcode", "1");
    if (opts.maxHeight) qs.set("maxHeight", String(opts.maxHeight));

    const res = await fetch(`${base()}${rewritePath("/stream/video")}/${encodeURIComponent(mediaId)}?${qs}`, {
        headers: { "X-Flux-Client": clientId },
    });

    if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        const err = new Error(body.error || `Stream resolve failed: HTTP ${res.status}`);
        err.status = res.status;
        err.apiCode = body.code;
        if (res.status === 403 || res.status === 401) window.dispatchEvent(new CustomEvent("flux:account-state-changed", { detail: { code: body.code } }));
        throw err;
    }

    const data = await res.json();

    if (data.mode === "direct") {
        return {
            mode: "direct",
            streamUrl: withStreamToken(data.streamUrl, streamToken),
            sessionId: null,
            duration: data.duration || null,
            clientId,
        };
    }

    // HLS — backend returns relative hlsUrl e.g. /stream/hls/<id>/index.m3u8
    const hlsUrl = data.hlsUrl?.startsWith("http") ? data.hlsUrl : `${base()}${data.hlsUrl}`;

    return {
        mode: "hls",
        hlsUrl,
        sessionId: data.sessionId,
        startSegment: data.startSegment || 0,
        segmentDuration: data.segmentDuration || 4,
        // FIX: ffmpeg's actual -ss seek target is
        // sourceStartOffset + startSegment*segmentDuration
        // (transcoderService.js), not just startSegment*segmentDuration.
        // The backend now reports sourceStartOffset as startTimeOffset —
        // without passing it through here, PlayerPage.jsx's own
        // sessionOffset math (subtitle clock, resume position, seek bar)
        // was silently wrong by that amount for any file with a non-zero
        // container start_time (documented MKV-remux case in
        // streamingEngine.js's extractMediaInfo).
        startTimeOffset: data.startTimeOffset || 0,
        // NEW — this is the actual fix for "resume plays from the wrong
        // spot" / audio-video mismatch specifically ON RESUME. The server
        // has been computing this the whole time (transcoderService.js's
        // measureRealStartOffset, session.measuredStartOffset) and
        // returning it right here in this same response — this function
        // just never read it. `-c:v copy` can't seek to an arbitrary
        // frame, only to the nearest keyframe at/after the requested
        // point (0.8s–9.6s past target, confirmed in production logs) —
        // that's unavoidable without re-encoding video. The fix isn't to
        // eliminate that snap, it's to tell the PLAYER where video
        // actually landed, so the seek bar / subtitle clock / resume
        // position all agree with reality instead of the original request.
        // Usually null on this FIRST response (the probe that measures it
        // runs async, doesn't block this reply — see streamController.js's
        // own "reverted: was blocking here" comment), so PlayerPage should
        // treat this as "if present, use it," and get the real value a few
        // seconds later from heartbeatSession's response instead (now
        // wired below — this was being silently discarded before).
        measuredStartOffset: data.measuredStartOffset ?? null,
        duration: data.duration || null,
        clientId,
    };
}

// ─── Session heartbeat ────────────────────────────────────────────────────────
//
// FIX (the actual resume/lip-sync-on-resume bug): this used to fire the
// ping and throw away the response entirely (`.catch(() => {})`, no
// `.then()`). The server's ping endpoint (streamController.js) has always
// returned `measuredStartOffset` and `avGapSec` in that response — real,
// per-session-measured values telling the client exactly where video
// actually landed after a resume seek and how far audio currently trails
// it. Discarding the response meant that data reached the browser and was
// then thrown away every single ping, forever — nothing downstream could
// ever correct for the keyframe-snap drift AUDIO_TRANSCODE resumes always
// have. Now returns the parsed body so a caller (PlayerPage's ping
// interval) can actually apply the correction once it arrives.
export async function heartbeatSession(sessionId, positionSec = 0, clientId) {
    if (!sessionId) return null;
    const cid = clientId || getOrCreateClientId();
    try {
        const res = await fetch(`${base()}${rewritePath("/stream")}/sessions/${sessionId}/ping`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-Flux-Client": cid,
            },
            body: JSON.stringify({ positionSec }),
        });
        if (!res.ok) return null;
        const data = await res.json();
        return {
            downloadPositionSec: data.downloadPositionSec ?? null,
            measuredStartOffset: data.measuredStartOffset ?? null,
            avGapSec: data.avGapSec ?? null,
        };
    } catch {
        return null;
    }
}

// ─── Stop session ─────────────────────────────────────────────────────────────

export function stopSession(sessionId, clientId) {
    if (!sessionId) return Promise.resolve();
    const cid = clientId || getOrCreateClientId();
    return fetch(`${base()}${rewritePath("/stream")}/sessions/${sessionId}`, {
        method: "DELETE",
        headers: { "X-Flux-Client": cid },
        keepalive: true,
    }).catch(() => {});
}

// ─── Media info fallback (NEW) ─────────────────────────────────────────────────
/**
 * getMediaInfoFallback — queries the mediaInfoStore cache (data/mediainfo.json)
 * by media id. Used as a fallback language source when a live track list
 * shows "und"/missing for an audio or subtitle track — this returns the same
 * already-inferred { audioTracks, subtitleTracks } with real languageName
 * fields, so the picker can patch in a name instead of showing a placeholder.
 *
 * @param {string} mediaId
 * @returns {Promise<{audioTracks: Array, subtitleTracks: Array} | null>}
 */
export async function getMediaInfoFallback(mediaId) {
    if (!mediaId) return null;
    try {
        const res = await fetch(`${base()}${rewritePath("/stream")}/mediainfo/${encodeURIComponent(mediaId)}`);
        if (!res.ok) return null;
        return await res.json();
    } catch {
        return null;
    }
}
