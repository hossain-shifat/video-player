"use strict";

/**
 * config/configDb.js — data access for FLUX's two configuration tables.
 *
 * Why not just prisma.systemSetting? Because the generated Prisma client only knows a model after the operator
 * has run `prisma db push` AND `prisma generate`. FLUX must work on a brand-new machine without either, so these two
 * tables are created by provision.js (plain DDL) and accessed here through Prisma's raw-query API, which every
 * generated client has. The tables are still declared in schema.prisma, so `prisma db push` never treats them as
 * strangers; the DDL below matches that declaration (timestamps are ISO-8601 TEXT, booleans 0/1).
 *
 * wrap(prisma) returns the same client with `systemSetting`, `installState` and `$transaction` replaced by this
 * implementation. If the object is not a real Prisma client (the unit-test double already has those tables as
 * models), it is returned unchanged.
 */

const DDL = [
    `CREATE TABLE IF NOT EXISTS "system_settings" (
        "key" TEXT NOT NULL PRIMARY KEY,
        "category" TEXT NOT NULL DEFAULT 'general',
        "isSecret" BOOLEAN NOT NULL DEFAULT false,
        "valuePlain" TEXT,
        "valueEnc" TEXT,
        "iv" TEXT,
        "tag" TEXT,
        "encVersion" INTEGER NOT NULL DEFAULT 1,
        "keyId" TEXT,
        "source" TEXT NOT NULL DEFAULT 'dashboard',
        "envFingerprint" TEXT,
        "updatedById" TEXT,
        "createdAt" TEXT NOT NULL,
        "updatedAt" TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS "system_settings_category_idx" ON "system_settings"("category")`,
    `CREATE TABLE IF NOT EXISTS "install_state" (
        "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'singleton',
        "status" TEXT NOT NULL DEFAULT 'incomplete',
        "legacy" BOOLEAN NOT NULL DEFAULT false,
        "adminUserId" TEXT,
        "initialAdminEmail" TEXT,
        "pinHash" TEXT,
        "pinSetAt" TEXT,
        "pinFailCount" INTEGER NOT NULL DEFAULT 0,
        "pinLockedUntil" TEXT,
        "configVersion" INTEGER NOT NULL DEFAULT 0,
        "migrationJson" TEXT NOT NULL DEFAULT '{}',
        "appVersion" TEXT,
        "completedAt" TEXT,
        "createdAt" TEXT NOT NULL,
        "updatedAt" TEXT NOT NULL
    )`,
];

const TABLES = {
    systemSetting: { table: "system_settings", pk: "key", bools: ["isSecret"], dates: ["createdAt", "updatedAt"] },
    installState: { table: "install_state", pk: "id", bools: ["legacy"], dates: ["createdAt", "updatedAt", "pinSetAt", "pinLockedUntil", "completedAt"] },
};
const COLS = {
    systemSetting: ["key", "category", "isSecret", "valuePlain", "valueEnc", "iv", "tag", "encVersion", "keyId", "source", "envFingerprint", "updatedById", "createdAt", "updatedAt"],
    installState: ["id", "status", "legacy", "adminUserId", "initialAdminEmail", "pinHash", "pinSetAt", "pinFailCount", "pinLockedUntil", "configVersion", "migrationJson", "appVersion", "completedAt", "createdAt", "updatedAt"],
};
const DEFAULTS = {
    systemSetting: { category: "general", isSecret: false, encVersion: 1, source: "dashboard" },
    installState: { id: "singleton", status: "incomplete", legacy: false, pinFailCount: 0, configVersion: 0, migrationJson: "{}" },
};

const q = (s) => `"${s}"`;
const toDb = (name, col, v) => {
    const t = TABLES[name];
    if (v === undefined) return null;
    if (t.bools.includes(col)) return v ? 1 : 0;
    if (t.dates.includes(col)) return v === null ? null : v instanceof Date ? v.toISOString() : String(v);
    return v;
};
function fromDb(name, row) {
    if (!row) return null;
    const t = TABLES[name];
    const o = { ...row };
    for (const b of t.bools) o[b] = !!Number(o[b]);
    for (const d of t.dates) o[d] = o[d] ? new Date(o[d]) : null;
    if (typeof o.encVersion === "bigint") o.encVersion = Number(o.encVersion);
    for (const k of ["pinFailCount", "configVersion"]) if (typeof o[k] === "bigint") o[k] = Number(o[k]);
    return o;
}

function whereSql(name, where = {}, params) {
    const parts = [];
    for (const [k, v] of Object.entries(where)) {
        if (!COLS[name].includes(k)) throw new Error(`unknown column ${k}`);
        if (v && typeof v === "object" && !(v instanceof Date) && "not" in v) parts.push(v.not === null ? `${q(k)} IS NOT NULL` : (params.push(toDb(name, k, v.not)), `${q(k)} <> ?`));
        else if (v === null) parts.push(`${q(k)} IS NULL`);
        else (params.push(toDb(name, k, v)), parts.push(`${q(k)} = ?`));
    }
    return parts.length ? " WHERE " + parts.join(" AND ") : "";
}

function model(name, exec) {
    const t = TABLES[name];
    const all = (sql, params) => exec.query(sql, params);
    const get = async (where) => {
        const p = [];
        const rows = await all(`SELECT * FROM ${q(t.table)}${whereSql(name, where, p)} LIMIT 1`, p);
        return fromDb(name, rows[0]);
    };
    const insert = async (data) => {
        const now = new Date();
        const rec = { ...DEFAULTS[name], createdAt: now, updatedAt: now, ...data };
        const cols = COLS[name].filter((c) => rec[c] !== undefined);
        await exec.run(`INSERT INTO ${q(t.table)} (${cols.map(q).join(",")}) VALUES (${cols.map(() => "?").join(",")})`, cols.map((c) => toDb(name, c, rec[c])));
        return get({ [t.pk]: rec[t.pk] });
    };
    const patchSql = (data, params) => {
        const sets = [];
        for (const [k, v] of Object.entries({ ...data, updatedAt: new Date() })) {
            if (!COLS[name].includes(k)) throw new Error(`unknown column ${k}`);
            if (v && typeof v === "object" && !(v instanceof Date) && "increment" in v) sets.push(`${q(k)} = ${q(k)} + ${Number(v.increment) | 0}`);
            else (params.push(toDb(name, k, v)), sets.push(`${q(k)} = ?`));
        }
        return sets.join(", ");
    };
    return {
        findMany: async ({ where } = {}) => {
            const p = [];
            return (await all(`SELECT * FROM ${q(t.table)}${whereSql(name, where, p)}`, p)).map((r) => fromDb(name, r));
        },
        findUnique: ({ where }) => get(where),
        count: async ({ where } = {}) => {
            const p = [];
            const r = await all(`SELECT COUNT(*) AS n FROM ${q(t.table)}${whereSql(name, where, p)}`, p);
            return Number(r[0].n);
        },
        create: ({ data }) =>
            insert(data).catch((e) => {
                if (/UNIQUE|PRIMARY KEY|constraint/i.test(e.message)) throw Object.assign(new Error("duplicate"), { code: "P2002" });
                throw e;
            }),
        update: async ({ where, data }) => {
            const p = [];
            const set = patchSql(data, p);
            const w = whereSql(name, where, p);
            const n = await exec.run(`UPDATE ${q(t.table)} SET ${set}${w}`, p);
            if (!n) throw Object.assign(new Error("Record to update not found."), { code: "P2025" });
            return get(where);
        },
        upsert: async ({ where, create, update }) => {
            const cur = await get(where);
            if (!cur) return insert({ ...create });
            const p = [];
            const set = patchSql(update, p);
            await exec.run(`UPDATE ${q(t.table)} SET ${set}${whereSql(name, where, p)}`, p);
            return get(where);
        },
        deleteMany: async ({ where } = {}) => {
            const p = [];
            return { count: await exec.run(`DELETE FROM ${q(t.table)}${whereSql(name, where, p)}`, p) };
        },
    };
}

const executor = (client) => ({
    query: (sql, params = []) => client.$queryRawUnsafe(sql, ...params),
    run: async (sql, params = []) => Number(await client.$executeRawUnsafe(sql, ...params)),
});

function wrap(prisma) {
    if (!prisma || typeof prisma.$queryRawUnsafe !== "function" || typeof prisma.$transaction !== "function") return prisma;
    if (prisma.__fluxConfigDb) return prisma;
    const top = executor(prisma);
    const ss = model("systemSetting", top);
    const is = model("installState", top);
    const view = (base, e) => ({ ...Object.fromEntries(["user", "auditEvent", "oTP", "pushDevice", "session", "device", "notification"].map((k) => [k, base[k]])), systemSetting: model("systemSetting", e), installState: model("installState", e) });
    return new Proxy(prisma, {
        get(target, p) {
            if (p === "__fluxConfigDb") return true;
            if (p === "systemSetting") return ss;
            if (p === "installState") return is;
            if (p === "$transaction")
                return (fn, opts) => (typeof fn === "function" ? target.$transaction((tx) => fn(view(tx, executor(tx))), opts) : target.$transaction(fn, opts));
            const v = target[p];
            return typeof v === "function" ? v.bind(target) : v;
        },
    });
}

module.exports = { wrap, DDL };
