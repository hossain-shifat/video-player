"use strict";
/**
 * scripts/preflight.js — prepares everything FLUX needs from the database side, so nobody types database commands.
 *   1. server/data folder + SQLite file   2. configuration tables   3. missing application tables (prisma db push)
 *   4. generated Prisma client (prisma generate)   5. tables of the database the client really opens
 * Called by: npm predev/prestart (--soft), supervisor.js (before server.js, and again if the client is ever missing).
 * Exit 0 = ready · 1 = needs a manual fix (message printed). --soft always exits 0 so the server can still start.
 */
const path = require("path");
const { spawnSync } = require("child_process");
try {
    require("dotenv").config({ path: path.join(__dirname, "..", ".env"), quiet: true });
} catch {}

const soft = process.argv.includes("--soft");
// the root launcher (flux.js) already ran this a moment ago — nothing to do twice
if (process.env.FLUX_PREFLIGHT_DONE === "1") process.exit(0);
const done = (code) => process.exit(soft ? 0 : code);

(async () => {
    const provision = require("../config/provision");
    const r = await provision.ensure();
    if (r.restartNeeded) {
        // client was just generated — a fresh process is needed to load it
        const again = spawnSync(process.execPath, [__filename, ...process.argv.slice(2)], { stdio: "inherit", env: process.env });
        return process.exit(again.status === null ? 1 : again.status);
    }
    if (!r.ok) {
        console.error("[Setup] " + r.error);
        return done(1);
    }
    const fix = await provision.ensureAppTables(require("../auth/prismaClient"));
    if (!fix.ok) {
        console.error("[Setup] " + fix.error);
        return done(1);
    }
    done(0);
})().catch((e) => {
    console.error("[Setup] " + ((e && e.message) || e));
    done(1);
});
