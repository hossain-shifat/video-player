"use strict";

/**
 * routes/system/discoveryRoutes.js
 *   GET /api/discovery        PUBLIC · minimal, non-sensitive: lets the frontend verify "this is FLUX", learn the
 *                             API version, which mount prefixes exist, and which sign-in options are on.
 *   GET /api/system/endpoints ADMIN  · the full method + path + access list generated from the live Express app.
 * Neither returns filesystem paths, credentials or configuration values.
 */

const express = require("express");
const fs = require("fs");
const path = require("path");
const cm = require("../../config/configManager");
const registry = require("../../utils/system/routeRegistry");
const origins = require("../../utils/system/originPolicy");
const { rateLimit } = require("../../auth/middleware/rateLimit");
const { authenticateJWT } = require("../../auth/middleware/authenticateJWT");
const { requireApprovedUser } = require("../../auth/middleware/requireApprovedUser");
const { requireRole } = require("../../auth/middleware/requireRole");

const API_VERSION = 1;
let VERSION = "1.0.0";
try {
    VERSION = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "package.json"), "utf8")).version;
} catch {
    /* keep default */
}

function create(app) {
    const router = express.Router();
    router.get("/discovery", rateLimit({ name: "discovery", max: 240, windowMs: 60_000 }), (req, res) => {
        let google = false;
        try {
            google = require("../../auth/services/googleOAuth").isGoogleEnabled();
        } catch {
            /* optional */
        }
        const host = req.get("host");
        res.set("Cache-Control", "no-store").json({
            app: "flux",
            apiVersion: API_VERSION,
            version: VERSION,
            name: cm.get("SERVER_NAME") || "FLUX",
            setupComplete: cm.isInstalled(),
            health: "/health",
            mounts: registry.publicMounts(registry.get(app)),
            prefixes: registry.publicPrefixes(registry.get(app)),
            publicUrl: cm.get("SERVER_BASE_URL") || null,
            // only echoed when the Host header is one of this server's own addresses (never an arbitrary client value)
            reachedAt: origins.isOwnHost(host) ? `${req.protocol}://${host}` : null,
            features: {
                passwordLogin: cm.getBool("AUTH_PASSWORD_LOGIN_ENABLED", true),
                googleLogin: google && cm.getBool("AUTH_GOOGLE_LOGIN_ENABLED", true),
                registration: cm.getBool("AUTH_REGISTRATION_ENABLED", true),
            },
        });
    });
    router.get("/system/endpoints", authenticateJWT, requireApprovedUser, requireRole("admin"), (req, res) => {
        const all = registry.get(app);
        res.set("Cache-Control", "no-store").json({ apiVersion: API_VERSION, count: all.length, endpoints: all });
    });
    return router;
}
module.exports = { create, API_VERSION };
