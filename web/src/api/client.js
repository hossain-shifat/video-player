/**
 * web/src/api/client.js — FLUX Axios API client
 *
 * Architecture:
 *  - One shared axios instance (BASE_URL, timeout, default headers)
 *  - Request interceptor: inject Authorization header from auth provider
 *  - Response interceptor: normalize errors, handle 401 silent refresh + retry,
 *    trigger re-auth modal when refresh also fails
 *  - `api` facade (get/post/patch/delete) keeps the same interface as before
 *    so all existing call-sites remain compatible without changes
 *
 * Auth wiring:
 *  AuthContext calls registerAuthProvider() after mount to wire up
 *  token getter, refresh callback, and unauthorized handler.
 */

import axios from "axios";
import { getApiBase } from "./connection";
import { rewritePath } from "./endpoints";

// Where the backend lives is no longer configured here. connection.js discovers it (same origin → remembered →
// VITE_API_URL → page host:port), proves it with GET /api/discovery and keeps getApiBase() current; endpoints.js
// maps mount prefixes to what the running server reports. This file only consumes them.

// ─── Stream token (issued by POST /stream/start/:id) ──────────────────────────
// <video>, <track> and <img> requests cannot send an Authorization header, so URLs for the
// protected /stream/* routes carry the short-lived token as ?st=. The server re-validates it
// against the live account on every request.
let _streamToken = null;
export function setStreamToken(token) {
    _streamToken = token || null;
}
export function getStreamToken() {
    return _streamToken;
}
export function withStreamToken(url, token = _streamToken) {
    if (!token || !url || /[?&]st=/.test(url)) return url;
    return `${url}${url.includes("?") ? "&" : "?"}st=${encodeURIComponent(token)}`;
}
// Live binding: always the CURRENT discovered base ("" = same origin).
export { API_BASE as API_BASE_URL } from "./connection";

// ─── Auth provider registration ───────────────────────────────────────────────
let _getToken = null;
let _doRefresh = null;
let _onUnauthorized = null;
let _isAuthLoading = true;

let _refreshInFlight = null;

export function registerAuthProvider(getToken, onUnauthorized, doRefresh) {
    _getToken = getToken;
    _onUnauthorized = onUnauthorized;
    _doRefresh = doRefresh || null;
}

export function setAuthLoading(loading) {
    _isAuthLoading = loading;
}

// Plain token getter for call sites that can't go through the axios instance
// (e.g. raw XMLHttpRequest used for upload-progress tracking in DashUploads.jsx).
// axios requests already get this automatically via the request interceptor below —
// this export exists only for those manual XHR cases.
export function getAuthToken() {
    return _getToken ? _getToken() : null;
}

// ─── Axios instance ───────────────────────────────────────────────────────────

// Random per-browser device secret (NOT an auth secret, NOT a fingerprint). The server hashes it and
// uses it — together with an HttpOnly cookie — to recognise "this browser" so repeat logins reuse one
// device record. Key deliberately has no "flux-" prefix so "Clear all local data" doesn't reset it.
const DEVICE_KEY = "did.v1";
function getDeviceSecret() {
    try {
        let v = localStorage.getItem(DEVICE_KEY);
        if (!v || !/^[A-Za-z0-9_-]{32,64}$/.test(v)) {
            const bytes = crypto.getRandomValues(new Uint8Array(32));
            v = btoa(String.fromCharCode(...bytes))
                .replace(/\+/g, "-")
                .replace(/\//g, "_")
                .replace(/=+$/, "");
            localStorage.setItem(DEVICE_KEY, v);
        }
        return v;
    } catch {
        return null;
    }
}

export const axiosInstance = axios.create({
    baseURL: getApiBase(),
    timeout: 30_000,
    withCredentials: true, // lets the browser keep/send the HttpOnly device cookie (CORS allows credentials)
    headers: {
        "Content-Type": "application/json",
    },
});

axiosInstance.interceptors.request.use((config) => {
    config.baseURL = getApiBase(); // follows re-discovery (server moved, network changed) with no page reload
    if (typeof config.url === "string") config.url = rewritePath(config.url);
    const token = _getToken ? _getToken() : null;
    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }
    const did = getDeviceSecret();
    if (did) config.headers["X-Flux-Device"] = did;
    return config;
});

axiosInstance.interceptors.response.use(
    (response) => response,
    async (error) => {
        const originalRequest = error.config;

        if (error.response) {
            error.status = error.response.status;
            const body = error.response.data;
            if (body?.error) {
                error.message = body.error;
            }
            if (body?.code) error.apiCode = body.code; // e.g. EMAIL_NOT_VERIFIED, PENDING_APPROVAL, OTP_LOCKED, RATE_LIMITED
            if (body?.retryAfterSec) error.retryAfterSec = body.retryAfterSec;
            // The account state changed under us (verification lost / approval revoked): let AuthContext re-read it.
            if (error.status === 403 && (body?.code === "EMAIL_NOT_VERIFIED" || body?.code === "PENDING_APPROVAL" || body?.code === "ACCESS_EXPIRED" || body?.code === "ACCOUNT_BLOCKED")) {
                window.dispatchEvent(new CustomEvent("flux:account-state-changed", { detail: { code: body.code } }));
            }
        } else if (error.code === "ECONNABORTED") {
            error.status = 408;
            error.message = "Request timed out";
        } else {
            error.status = 0;
            error.message = error.message || "Network error";
        }

        const hadToken = !!originalRequest?.headers?.Authorization;
        const isRetry = originalRequest?._retry;

        if (error.status === 401 && !isRetry && hadToken && _doRefresh && !_isAuthLoading) {
            originalRequest._retry = true;
            try {
                if (!_refreshInFlight) {
                    _refreshInFlight = _doRefresh().finally(() => {
                        _refreshInFlight = null;
                    });
                }
                const newToken = await _refreshInFlight;
                if (newToken) {
                    originalRequest.headers.Authorization = `Bearer ${newToken}`;
                    return axiosInstance(originalRequest);
                }
            } catch {
                // Refresh failed — fall through to modal/throw
            }
        }

        if (error.status === 401 && !_isAuthLoading && hadToken && !originalRequest?._skipAuthHandler) {
            if (_onUnauthorized) _onUnauthorized();
        }

        return Promise.reject(error);
    },
);

// ─── api facade ────────────────────────────────────────────────────────────

async function request(path, axiosConfig = {}, extraOptions = {}) {
    try {
        const config = {
            ...axiosConfig,
            url: path,
        };
        if (extraOptions.skipAuthHandler) {
            config._skipAuthHandler = true;
        }
        if (extraOptions.headers) {
            config.headers = { ...config.headers, ...extraOptions.headers };
        }
        const response = await axiosInstance(config);
        if (response.status === 204) return null;
        return response.data;
    } catch (error) {
        throw error;
    }
}

export const api = {
    get: (path, opts = {}) => request(path, { method: "get" }, opts),
    post: (path, body, opts = {}) => request(path, { method: "post", data: body }, opts),
    patch: (path, body, opts = {}) => request(path, { method: "patch", data: body }, opts),
    delete: (path, opts = {}) => request(path, { method: "delete" }, opts),

    streamUrl: (id) => `${getApiBase()}${rewritePath("/stream/video")}/${id}`,
    subtitleUrl: (encoded) => withStreamToken(`${getApiBase()}${rewritePath("/stream/subtitle")}/${encoded}`),
    streamStartUrl: (id) => `${getApiBase()}${rewritePath("/stream/start")}/${id}`,

    /**
     * thumbnailUrl — points an <img> straight at the on-demand ffmpeg
     * frame-extraction route. clientId is required AS A QUERY PARAM
     * (not a header) because <img> tags can't set custom headers.
     */
    thumbnailUrl: (id, time, clientId) => `${getApiBase()}${rewritePath("/api/media")}/${id}/thumbnail?time=${Math.max(0, Math.round(time || 0))}${clientId ? `&clientId=${encodeURIComponent(clientId)}` : ""}`,
};
