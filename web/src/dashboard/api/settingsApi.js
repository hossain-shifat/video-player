// web/src/Dashboard/Api/settingsApi.js — client for /api/config (admin only; the server enforces it).
// Secrets are never returned: items carry `configured` + a fixed mask. Sensitive calls need the Configuration PIN,
// supplied as { pin } or — after one successful /pin/verify — as a 5-minute unlock token header.
import { api } from "../Shared";
import { ep } from "../../Api/endpoints";

let unlock = null; // { token, exp } — memory only, never persisted
export const getUnlock = () => (unlock && unlock.exp > Date.now() + 2000 ? unlock : null);
export const clearUnlock = () => (unlock = null);
const H = () => (getUnlock() ? { headers: { "X-Flux-Config-Unlock": unlock.token } } : {});
const P = () => ep("config");

export const settingsApi = {
    overview: () => api.get(`${P()}/overview`),
    settings: (category) => api.get(`${P()}/settings${category ? `?category=${encodeURIComponent(category)}` : ""}`),
    save: (category, changes, pin) => api.patch(`${P()}/settings`, { category, changes, ...(pin ? { pin } : {}) }, H()),
    remove: (body, pin) => api.post(`${P()}/settings/remove`, { ...body, ...(pin ? { pin } : {}) }, H()),
    envStatus: () => api.get(`${P()}/env-status`),
    migrate: (pin) => api.post(`${P()}/migrate`, pin ? { pin } : {}, H()),
    async verifyPin(pin) {
        const r = await api.post(`${P()}/pin/verify`, { pin });
        unlock = { token: r.unlockToken, exp: r.expiresAt };
        return r;
    },
    changePin: (currentPin, newPin) => api.post(`${P()}/pin/change`, { currentPin, newPin }).then((r) => (clearUnlock(), r)),
    setupPin: (password, newPin) => api.post(`${P()}/pin/setup`, { password, newPin }),
    security: () => api.get(`${P()}/security`),
    adminInfo: () => api.get(`${P()}/admin-info`),
    test: (target, candidate) => api.post(`${P()}/test/${target}`, candidate ? { candidate } : {}),
    sendTestEmail: (to) => api.post(`${P()}/email/test-send`, to ? { to } : {}),
    firebase: () => api.get(`${P()}/firebase`),
    uploadFirebase: (serviceAccountJson, pin) => api.post(`${P()}/firebase/upload`, { serviceAccountJson, ...(pin ? { pin } : {}) }, H()),
    testNotification: () => api.post(`${P()}/firebase/test-notification`, {}),
    streaming: () => api.get(`${P()}/streaming`),
    probeHardware: () => api.post(`${P()}/streaming/probe-hardware`, {}),
    storage: () => api.get(`${P()}/storage`),
    cleanTemp: () => api.post(`${P()}/storage/clean-temp`, {}),
    clearCache: () => api.post(`${P()}/storage/clear-cache`, {}),
    server: () => api.get(`${P()}/server`),
    restart: (pin) => api.post(`${P()}/restart`, pin ? { pin } : {}, H()),
    audit: (p) => api.get(`${P()}/audit?${new URLSearchParams(Object.fromEntries(Object.entries(p).filter(([, v]) => v !== "" && v != null)))}`),
    diagnostics: () => api.get(`${P()}/diagnostics`),
    runDiagnostics: () => api.post(`${P()}/diagnostics/run`, {}),
    exportSettings: () => api.get(`${P()}/export`),
    importSettings: (settings, pin) => api.post(`${P()}/import`, { settings, ...(pin ? { pin } : {}) }, H()),
};
