"use strict";
/**
 * scripts/generate-client.js — runs after `npm install` (package.json "postinstall").
 * Generates the Prisma client and records a hash of prisma/schema.prisma, so FLUX regenerates it again only when that file changes.
 * Never fails the install: if anything goes wrong, config/provision.js repairs it on the first start.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

const SERVER = path.resolve(__dirname, "..");
const schema = path.join(SERVER, "prisma", "schema.prisma");

let bin;
try {
    bin = require.resolve("prisma/build/index.js", { paths: [SERVER] });
} catch {
    console.log("[prisma] CLI not installed yet — skipped");
    process.exit(0);
}
if (!fs.existsSync(schema)) {
    console.log("[prisma] prisma/schema.prisma not found — skipped");
    process.exit(0);
}

const r = spawnSync(process.execPath, [bin, "generate"], { cwd: SERVER, stdio: "inherit", env: { ...process.env, PRISMA_HIDE_UPDATE_MESSAGE: "1" } });
if (r.status === 0) {
    try {
        fs.writeFileSync(path.join(SERVER, "node_modules", ".flux-schema-hash"), crypto.createHash("sha1").update(fs.readFileSync(schema)).digest("hex"));
    } catch {}
} else {
    console.log("[prisma] generate did not finish — FLUX will retry automatically on first start");
}
process.exit(0);
