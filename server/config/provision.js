"use strict";

/**
 * config/provision.js — first-boot self-provisioning, so nobody has to type database commands.
 *
 *   1. data folder + SQLite file path:   DATABASE_URL, or the default  server/data/flux-auth.db  (created if missing)
 *   2. FLUX's configuration tables:      plain `CREATE TABLE IF NOT EXISTS` (idempotent, never touches your data)
 *   3. the application tables (users…):  only when they do not exist at all → runs `prisma db push` for you
 *   4. the generated Prisma client:      when it is missing → runs `prisma generate`, then asks for ONE restart
 *
 * Existing installations (tables already there) only get step 2. `db push --accept-data-loss` is NEVER run on a
 * database that already has the users table.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const { pathToFileURL, fileURLToPath } = require("url");

const SERVER_DIR = path.resolve(__dirname, "..");
const log = (m) => console.log(`[Setup] ${m}`);

function dbFile() {
    const env = process.env.DATABASE_URL;
    if (env && !env.includes("undefined")) {
        if (/^file:\.{1,2}[\\/]/.test(env)) return path.resolve(SERVER_DIR, env.replace(/^file:/, ""));
        if (env.startsWith("file:///")) {
            try {
                return fileURLToPath(new URL(env));
            } catch {
                /* fall through */
            }
        }
        if (env.startsWith("file:")) return path.resolve(env.slice(5));
        return null; // a non-file URL (e.g. Turso) — nothing for us to create locally
    }
    return path.join(SERVER_DIR, "data", "flux-auth.db");
}
const cliUrl = (file) => "file:" + file.replace(/\\/g, "/");

/** Run the Prisma CLI. If this Prisma version rejects an option ("unknown or unexpected option: --x"), retry without it. */
async function runPrisma(args, file) {
    let a = [...args];
    for (let i = 0; i < 4; i++) {
        const r = await runPrismaOnce(a, file);
        const m = !r.ok && /unknown or unexpected option:?\s*(--[a-z-]+)/i.exec(r.out);
        if (!m || !a.includes(m[1])) return r;
        a = a.filter((x) => x !== m[1]);
    }
    return runPrismaOnce(a, file);
}
function runPrismaOnce(args, file) {
    return new Promise((resolve) => {
        let bin;
        try {
            bin = require.resolve("prisma/build/index.js", { paths: [SERVER_DIR] });
        } catch {
            bin = path.join(SERVER_DIR, "node_modules", "prisma", "build", "index.js");
        }
        if (!fs.existsSync(bin)) return resolve({ ok: false, out: "The prisma package is not installed (run `npm install` in server/)." });
        let out = "";
        const p = spawn(process.execPath, [bin, ...args], { cwd: SERVER_DIR, env: { ...process.env, DATABASE_URL: cliUrl(file), PRISMA_HIDE_UPDATE_MESSAGE: "1", CI: "1" }, windowsHide: true });
        const t = setTimeout(() => p.kill(), 180000);
        p.stdout.on("data", (d) => (out += d));
        p.stderr.on("data", (d) => (out += d));
        p.on("error", (e) => (clearTimeout(t), resolve({ ok: false, out: e.message })));
        p.on("close", (code) => (clearTimeout(t), resolve({ ok: code === 0, out: out.slice(-1500) })));
    });
}

async function tables(file) {
    const { createClient } = require("@libsql/client");
    const c = createClient({ url: pathToFileURL(file).href });
    try {
        return {
            client: c,
            has: async (name) => (await c.execute({ sql: "SELECT name FROM sqlite_master WHERE type='table' AND name = ?", args: [name] })).rows.length > 0,
        };
    } catch (e) {
        c.close();
        throw e;
    }
}

/** @returns {{ok:boolean, restartNeeded?:boolean, steps:string[], error?:string}} */
async function ensure() {
    const steps = [];
    const file = dbFile();
    if (!file) return { ok: true, steps: ["external database — nothing to create"] };
    try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        steps.push("data folder ready");
    } catch (e) {
        return { ok: false, steps, error: `Cannot create the data folder ${path.dirname(file)} (${e.code || e.message}). Check that FLUX may write to server/data.` };
    }

    // 2) configuration tables (+ 3 check for the application tables) through libsql directly — no Prisma needed yet
    let hasUsers = false;
    try {
        const { DDL } = require("./configDb");
        const t = await tables(file);
        try {
            for (const sql of DDL) await t.client.execute(sql);
            steps.push("configuration tables ready");
            hasUsers = await t.has("users");
        } finally {
            t.client.close();
        }
    } catch (e) {
        return { ok: false, steps, error: `Could not open the database (${e.message}).` };
    }

    // 3) generated client FIRST — it does not depend on the database, and a missing client is what stops the server from even loading.
    //    Regenerated only when it is missing OR prisma/schema.prisma changed since the last generate (hash marker) — never on every start.
    const schemaFile = path.join(SERVER_DIR, "prisma", "schema.prisma");
    const hashFile = path.join(SERVER_DIR, "node_modules", ".flux-schema-hash");
    let schemaHash = "";
    try {
        schemaHash = crypto.createHash("sha1").update(fs.readFileSync(schemaFile)).digest("hex");
    } catch {}
    let regenerate = null;
    try {
        require("../auth/prismaClient");
        let saved = "";
        try {
            saved = fs.readFileSync(hashFile, "utf8").trim();
        } catch {}
        if (schemaHash && saved !== schemaHash) regenerate = new Error("prisma/schema.prisma changed since the client was generated");
    } catch (e) {
        if (!/generate|did not initialize|\.prisma|@prisma\/client/i.test(e.message)) return { ok: false, steps, error: `Database client failed to start: ${e.message}` };
        regenerate = e;
    }
    if (regenerate) {
        const marker = path.join(path.dirname(file), ".provision-generate");
        // Loop guard: generating up to 3 times within 2 minutes is fine (e.g. node_modules rebuilt); more means generate does not help.
        let tries = 0;
        try {
            if (fs.existsSync(marker) && Date.now() - fs.statSync(marker).mtimeMs < 120000) tries = parseInt(fs.readFileSync(marker, "utf8"), 10) || 1;
        } catch {}
        if (tries >= 3) return { ok: false, steps, error: `The Prisma client is still unavailable after generating it ${tries} times: ${regenerate.message}\nRun in server/:  npx prisma generate` };
        log("Preparing the database client (one-time)…");
        fs.writeFileSync(marker, String(tries + 1));
        const g = await runPrisma(["generate"], file);
        if (!g.ok) return { ok: false, steps, error: `Automatic client generation failed:\n${g.out}\nRun in server/:  npx prisma generate` };
        try {
            if (schemaHash) fs.writeFileSync(hashFile, schemaHash);
        } catch {}
        steps.push("database client generated");
        return { ok: true, restartNeeded: true, steps };
    }

    // 4) application tables
    if (!hasUsers) {
        log("New database — creating the application tables (one-time, about 10 seconds)…");
        const r = await runPrisma(["db", "push"], file);
        if (!r.ok) return { ok: false, steps, error: `Automatic database setup failed:\n${r.out}\nYou can run it by hand in server/:  npx prisma db push` };
        steps.push("application tables created");
    }

    return { ok: true, steps };
}

/**
 * Step 5 — make sure the database the RUNNING Prisma client really talks to has every application table.
 * (auth/prismaClient.js may resolve its own database file, so it can differ from dbFile() above — asking the
 * client itself via PRAGMA database_list is the only reliable way to know.) Only ever ADDS tables:
 * `db push` runs without --accept-data-loss when the database already holds users.
 */
function expectedTables() {
    try {
        const schema = fs.readFileSync(path.join(SERVER_DIR, "prisma", "schema.prisma"), "utf8");
        return [...schema.matchAll(/@@map\("([^"]+)"\)/g)].map((m) => m[1]);
    } catch {
        return ["users", "sessions", "notifications"];
    }
}

async function ensureAppTables(client) {
    if (!client || typeof client.$queryRawUnsafe !== "function") return { ok: true, skipped: true };
    const names = async () => (await client.$queryRawUnsafe("SELECT name FROM sqlite_master WHERE type='table'")).map((r) => r.name);
    let have;
    try {
        have = await names();
    } catch (e) {
        return { ok: false, error: `Cannot read the application database (${e.message}).` };
    }
    const missing = expectedTables().filter((t) => !have.includes(t));
    if (!missing.length) return { ok: true, created: [] };

    let file = null;
    try {
        const rows = await client.$queryRawUnsafe("PRAGMA database_list");
        const main = rows.find((r) => r.name === "main") || rows[0];
        if (main && main.file) file = path.resolve(String(main.file));
    } catch {
        /* fall back below */
    }
    file = file || dbFile();
    if (!file) return { ok: false, error: `Tables are missing (${missing.join(", ")}) in a remote database. Run in server/:  npx prisma db push` };

    log(`Creating missing database tables (${missing.length}) — one-time, a few seconds…`);
    const args = ["db", "push"]; // never --accept-data-loss: automation only ever adds
    const r = await runPrisma(args, file);
    if (!r.ok) return { ok: false, error: `Automatic database setup failed:\n${r.out}\nYou can run it by hand in server/:  npx prisma db push` };
    let after;
    try {
        after = await names();
    } catch (e) {
        return { ok: false, error: e.message };
    }
    const still = missing.filter((t) => !after.includes(t));
    if (still.length) return { ok: false, error: `Tables still missing after setup: ${still.join(", ")}. Run in server/:  npx prisma db push` };
    return { ok: true, created: missing };
}

module.exports = { ensure, ensureAppTables, dbFile };
