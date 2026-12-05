// web/src/Setup/setupApi.js — first-run installation API (PUBLIC while installation is incomplete).
// Every call skips the auth handler: there is no session yet, and a 401 here must never open a sign-in prompt.
import { api } from "../Api/client";

const opt = { skipAuthHandler: true };
const P = "/api/setup";

export const setupApi = {
    status: () => api.get(`${P}/status`, opt),
    validate: (step, body) => api.post(`${P}/validate`, { step, ...body }, opt),
    testEmail: (body) => api.post(`${P}/test/email`, body, opt),
    testIntegration: (kind, body) => api.post(`${P}/test/${kind}`, body || {}, opt),
    review: (payload) => api.post(`${P}/review`, payload, opt),
    finish: (payload) => api.post(`${P}/finish`, payload, opt),
};

/** Turn an API error into a short message + per-field errors. */
export function explain(err) {
    const fields = err?.response?.data?.fields || {};
    return { message: err?.message || "Something went wrong", fields, code: err?.apiCode || err?.response?.data?.code };
}
