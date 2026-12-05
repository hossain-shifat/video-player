"use strict";

/**
 * routes/system/setupRoutes.js — mounted at /api/setup. PUBLIC, but alive only while installation is
 * incomplete: once InstallState.status === "complete" every route except GET /status answers 410.
 * No endpoint returns a secret; tests accept candidate values in the body and never store them.
 */

const express = require("express");
const cm = require("../../config/configManager");
const install = require("../../config/installService");
const { rateLimit } = require("../../auth/middleware/rateLimit");

const router = express.Router();
const MIN = 60 * 1000;
router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});
// installation "complete" but no administrator exists → the wizard must be reachable again (see cm.reconcileInstall)
router.use(async (req, res, next) => {
    try {
        await cm.reconcileInstall();
    } catch (e) {
        console.error("[Setup] reconcile failed:", e.message);
    }
    next();
});

const gate = (req, res, next) => {
    if (cm.isInstalled()) return res.status(410).json({ error: "Setup is already complete.", code: "ALREADY_INSTALLED" });
    if (!cm.status().ready) return res.status(503).json({ error: cm.status().degraded || "Configuration store unavailable", code: "STORE_UNAVAILABLE" });
    next();
};
const wrap = (fn) => async (req, res) => {
    try {
        res.json(await fn(req));
    } catch (e) {
        if (e instanceof cm.ConfigError) return res.status(e.status).json({ error: e.message, code: e.code, fields: e.fields });
        console.error("[Setup]", e);
        res.status(500).json({ error: "Setup failed" });
    }
};

router.get(
    "/status",
    rateLimit({ name: "setup-status", max: 120, windowMs: MIN }),
    wrap(async () => {
        const s = install.status();
        return s.installed ? { installed: true, version: s.version } : s; // after install: nothing else is disclosed
    }),
);

// Manual-installation path: every variable FLUX understands, no values (generated from the live registry).
router.get("/env-example", gate, rateLimit({ name: "setup-env", max: 30, windowMs: 10 * MIN }), (req, res) => {
    res.set("Content-Type", "text/plain; charset=utf-8").set("Content-Disposition", 'attachment; filename=".env.example"').send(require("../../config/envExample").build());
});

const testLimit = rateLimit({ name: "setup-test", max: 25, windowMs: 10 * MIN, message: "Too many connection tests. Wait a few minutes." });
router.post("/validate", gate, rateLimit({ name: "setup-validate", max: 120, windowMs: 10 * MIN }), wrap(async (req) => {
    const n = install.normalise(req.body);
    const step = req.body?.step;
    const fields = step === "admin" ? install.validateAdmin(n) : install.validateServer(n);
    return { ok: Object.keys(fields).length === 0, fields };
}));
router.post("/test/email", gate, testLimit, wrap(async (req) => install.testEmail(req.body || {})));
router.post("/test/:kind", gate, testLimit, wrap(async (req) => install.testIntegration(req.params.kind, req.body || {})));
router.post("/review", gate, rateLimit({ name: "setup-review", max: 30, windowMs: 10 * MIN }), wrap(async (req) => install.review(req.body)));
router.post("/finish", gate, rateLimit({ name: "setup-finish", max: 6, windowMs: 15 * MIN, message: "Too many attempts. Wait a few minutes." }), wrap(async (req) => install.finish(req.body)));

module.exports = router;
