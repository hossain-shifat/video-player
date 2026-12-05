#!/usr/bin/env node
"use strict";
/**
 * npm run setup:test — try the first-run setup wizard WITHOUT touching your real data.
 *
 * Starts FLUX against a throw-away database + encryption key (server/data/setup-test/…), so it behaves like a brand
 * new install: the web app redirects to /setup, FLUX creates the tables itself, you click through the wizard.
 * Your real database, users and .env are never read or changed. Press Ctrl+C when done: the test files are deleted.
 */
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const root = path.resolve(__dirname, "..");
const dir = path.join(root, "data", "setup-test");
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });

const env = {
    ...process.env,
    DATABASE_URL: "file:" + path.join(dir, "test.db").replace(/\\/g, "/"),
    FLUX_MASTER_KEY_FILE: path.join(dir, "master.key"),
    ADMIN_EMAIL: "", // let the wizard ask for it
};
console.log("\n  FLUX setup test mode — using a temporary database.\n  1) keep this window open   2) start the web app (cd web && npm run dev)   3) open http://localhost:5173\n  Ctrl+C stops it and deletes the test data.\n");
const child = spawn(process.execPath, [path.join(root, "supervisor.js")], { cwd: root, env, stdio: "inherit" });
const clean = () => {
    try { child.kill("SIGINT"); } catch { /* already gone */ }
    setTimeout(() => { fs.rmSync(dir, { recursive: true, force: true }); console.log("\n  Test data removed."); process.exit(0); }, 1500);
};
process.on("SIGINT", clean);
process.on("SIGTERM", clean);
child.on("exit", () => { fs.rmSync(dir, { recursive: true, force: true }); process.exit(0); });
