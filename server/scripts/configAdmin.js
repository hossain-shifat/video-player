#!/usr/bin/env node
"use strict";
/**
 * scripts/configAdmin.js — server-console recovery for the configuration system.
 * There is deliberately NO web endpoint for any of this ("Nobody can reset a PIN for you remotely").
 * Whoever can run this has shell access to the server and to the master key file, i.e. is the server owner.
 *
 *   node scripts/configAdmin.js status        show store / key / PIN state (no secrets)
 *   node scripts/configAdmin.js reset-pin     remove the Configuration PIN (an administrator then sets a new one from Settings → Security)
 *   node scripts/configAdmin.js rotate-key    generate a new master key and re-encrypt every stored secret (old keyring kept as *.bak-<time>)
 *   node scripts/configAdmin.js list-admins   administrator accounts (email, status, verified)
 *   node scripts/configAdmin.js set-admin-password <email> [new-password]   set a new password (a strong one is generated and printed once if you give none); signs the account out everywhere
 *   node scripts/configAdmin.js reset-setup [--force]   open the first-run wizard again (settings are kept). Refused while an administrator exists unless --force
 *
 * Docker / CasaOS:  docker exec -it <container> node scripts/configAdmin.js status
 */
require("dotenv").config();
const cm = require("../config/configManager");

(async () => {
    const cmd = process.argv[2];
    await cm.init();
    const st = cm.status();
    if (!st.ready) {
        console.error("Configuration store not ready:", st.degraded);
        process.exit(2);
    }
    if (cmd === "status") {
        const i = cm.getInstall();
        console.log(JSON.stringify({ installed: cm.isInstalled(), legacy: !!i.legacy, configVersion: i.configVersion, pinSet: cm.hasPin(), pinSetAt: i.pinSetAt, masterKey: st.masterKey, keyFile: cm._.keyFilePath() }, null, 2));
    } else if (cmd === "env-example") {
        const file = require("path").join(__dirname, "..", ".env.example");
        require("fs").writeFileSync(file, require("../config/envExample").build());
        console.log("Wrote " + file);
    } else if (cmd === "env") {
        // Which variables FLUX can see (names and status only — never values). Use this when a setting looks "missing".
        for (const r of cm.envStatus().filter((x) => x.envPresent)) console.log(`${r.key.padEnd(34)} ${r.status.padEnd(16)} ${r.sourceLabel}`);
        console.log("(only variables that are set are listed; placeholders show as 'invalid')");
    } else if (cmd === "reset-pin") {
        await cm.resetPinFromServer();
        console.log("Configuration PIN removed. Sign in as an administrator and set a new one in Settings → Security.");
    } else if (cmd === "rotate-key") {
        const r = await cm.rotateMasterKey();
        console.log(`Master key rotated (${r.keyId}). Re-encrypted ${r.reencrypted} secret(s). Previous keyring saved as ${r.backup} — keep it until you have verified a backup of the new key file.`);
    } else if (cmd === "list-admins") {
        const raw = require("../auth/prismaClient");
        const rows = await raw.user.findMany({ where: { role: "admin", deletedAt: null }, select: { email: true, name: true, status: true, emailVerified: true } });
        if (!rows.length) console.log("No administrator account exists. Run:  node scripts/configAdmin.js reset-setup   (the setup wizard creates one)");
        for (const r of rows) console.log(`${r.email}  ·  ${r.name}  ·  status ${r.status}  ·  email ${r.emailVerified ? "verified" : "NOT verified (sign-in prints a code in this server's console when no mail provider is set up)"}`);
    } else if (cmd === "set-admin-password") {
        const email = String(process.argv[3] || "").trim().toLowerCase();
        if (!email) throw new Error("Usage: node scripts/configAdmin.js set-admin-password <email> [new-password]");
        const raw = require("../auth/prismaClient");
        const user = await raw.user.findUnique({ where: { email } });
        if (!user || user.role !== "admin") throw new Error(`No administrator with the email ${email}. See:  node scripts/configAdmin.js list-admins`);
        const given = process.argv[4];
        const password = given || require("crypto").randomBytes(15).toString("base64url");
        if (password.length < 10) throw new Error("Use at least 10 characters.");
        const argon2 = require("argon2");
        const passwordHash = await argon2.hash(password, { type: argon2.argon2id, memoryCost: 2 ** 16, timeCost: 3, parallelism: 1 });
        await raw.user.update({ where: { id: user.id }, data: { passwordHash } });
        try {
            await raw.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: "revoked_by_owner" } });
        } catch {
            /* sessions are optional here */
        }
        console.log(`Password changed for ${email}; every session of that account was signed out.${given ? "" : `\nNew password (shown once): ${password}`}`);
    } else if (cmd === "reset-setup") {
        const raw = require("../auth/prismaClient");
        const admins = await raw.user.count({ where: { role: "admin", deletedAt: null } });
        if (admins > 0 && !process.argv.includes("--force")) throw new Error(`${admins} administrator account(s) exist. Use  set-admin-password <email>  instead, or add --force to run the setup wizard again anyway.`);
        const row = await raw.installState.findUnique({ where: { id: "singleton" } });
        let mig = {};
        try {
            mig = JSON.parse(row?.migrationJson || "{}");
        } catch {}
        // wizardForced: the wizard was opened on purpose — credentials in the environment must not skip it again
        await raw.installState.update({ where: { id: "singleton" }, data: { status: "incomplete", legacy: false, completedAt: null, adminUserId: null, migrationJson: JSON.stringify({ ...mig, wizardForced: true }), updatedAt: new Date().toISOString() } });
        console.log("Setup is open again — start FLUX and open the site; the wizard creates a new administrator. Stored settings and media data are untouched.");
    } else {
        console.log("Usage: node scripts/configAdmin.js <status | env | env-example | reset-pin | rotate-key | list-admins | set-admin-password | reset-setup>");
        process.exit(1);
    }
    process.exit(0);
})().catch((e) => {
    console.error("Failed:", e.message);
    process.exit(1);
});
