"use strict";

/**
 * config/configRegistry.js — the ONE list of every setting FLUX can manage.
 *
 * Pure data + validators (no I/O except the optional directory probe). configManager.js reads this to
 * decide: secret or not, who may change it, whether a change is live or needs a restart, and how to
 * validate it. Env-var names are the project's existing ones and are never renamed.
 *
 * apply   "live"    → services read process.env at call time (or are re-initialised by a hook) — effective now.
 *         "restart" → the value is read once at boot — shown as "Restart required" until the server restarts.
 * policy  "migratable" → env value can be migrated into the encrypted store, then edited from the dashboard.
 *         "env-first"  → startup-critical: env wins forever; dashboard may set it only while env is absent.
 *         "env-only"   → never editable from the dashboard (shown read-only with its source).
 *         "reserved"   → documented in .env-stracture but not consumed by the current code (shown, never active).
 */

const fs = require("fs");
const path = require("path");

const CATEGORIES = ["general", "server", "streaming", "storage", "email", "metadata", "authentication", "notifications", "security", "advanced"];

// Integration groups (what "Remove Configuration" / "Test" operate on). 6 counted integrations → "x of 6 configured".
const GROUPS = {
    email: { label: "Email", keys: ["EMAIL_PROVIDER", "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_SECURITY", "SMTP_FROM", "RESEND_API_KEY", "RESEND_FROM", "RESEND_ACCOUNT_EMAIL", "EMAIL_FROM_NAME"], counted: true },
    tmdb: { label: "TMDB", keys: ["TMDB_API_KEY", "TMDB_READ_ACCESS_TOKEN"], counted: true },
    omdb: { label: "OMDb", keys: ["OMDB_API_KEY"], counted: true },
    google: { label: "Google OAuth", keys: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_CALLBACK_URL"], counted: true },
    firebase: { label: "Firebase", keys: ["FIREBASE_SERVICE_ACCOUNT_JSON"], counted: true },
    subsource: { label: "SubSource", keys: ["SUBSOURCE_API"], counted: true },
    imgbb: { label: "ImgBB", keys: ["IMGBB_API_KEY"], counted: false },
    youtube: { label: "YouTube", keys: ["YOUTUBE_API_KEY"], counted: false },
    logodev: { label: "Logo.dev", keys: ["LOGO_DEV_SECRET_KEY"], counted: false },
};

const REGISTRY = [];
function def(key, o) {
    REGISTRY.push({ key, category: "general", kind: "string", secret: false, apply: "live", policy: "migratable", group: null, label: key, ...o });
}

// ─── validators ──────────────────────────────────────────────────────────────
const bad = (msg) => ({ ok: false, error: msg });
const good = (value) => ({ ok: true, value });

const PLACEHOLDER_RE = /^(your[_-].*|.*[_-]here|changeme|change[_-]?me|xxx+|todo|null|undefined)$|CHANGE[-_ ]?THIS/i;
function isPlaceholder(v) {
    return typeof v === "string" && PLACEHOLDER_RE.test(v.trim());
}

const vString = (max = 200) => (v) => {
    const s = String(v ?? "").trim();
    if (/[\u0000-\u001f]/.test(s)) return bad("Contains control characters");
    if (s.length > max) return bad(`Must be at most ${max} characters`);
    return good(s);
};
const vInt = (min, max) => (v) => {
    const s = String(v ?? "").trim();
    if (!/^-?\d+$/.test(s)) return bad("Must be a whole number");
    const n = parseInt(s, 10);
    if (n < min || n > max) return bad(`Must be between ${min} and ${max}`);
    return good(String(n));
};
const vFloat = (min, max) => (v) => {
    const n = Number(String(v ?? "").trim());
    if (!Number.isFinite(n)) return bad("Must be a number");
    if (n < min || n > max) return bad(`Must be between ${min} and ${max}`);
    return good(String(n));
};
const vBool = (v) => {
    const s = String(v ?? "").trim().toLowerCase();
    if (["1", "true", "yes", "on"].includes(s)) return good("true");
    if (["0", "false", "no", "off"].includes(s)) return good("false");
    return bad("Must be on or off");
};
// ENABLE_MULTI_QUALITY historically uses "1" (transcoderService compares === "1") → keep its format.
const vBool01 = (v) => {
    const r = vBool(v);
    return r.ok ? good(r.value === "true" ? "1" : "0") : r;
};
const vEnum = (values) => (v) => {
    const s = String(v ?? "").trim().toLowerCase();
    return values.includes(s) ? good(s) : bad(`Must be one of: ${values.join(", ")}`);
};
const vSecret = (min = 8, max = 4096) => (v) => {
    const s = String(v ?? "").trim();
    if (s.length < min) return bad("This looks too short to be a valid key");
    if (s.length > max) return bad("Too long");
    if (/[\u0000-\u001f\s]/.test(s)) return bad("Must not contain spaces or line breaks");
    if (isPlaceholder(s)) return bad("This is a placeholder, not a real key");
    return good(s);
};
const vEmail = (v) => {
    const s = String(v ?? "").trim();
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(s) || s.length > 254) return bad("Enter a valid email address");
    return good(s.toLowerCase());
};
// "Name <a@b.c>" or "a@b.c"
const vSender = (v) => {
    const s = String(v ?? "").trim();
    if (/[\r\n]/.test(s) || s.length > 300) return bad("Enter a valid sender");
    const m = s.match(/<([^<>]+)>\s*$/);
    const addr = m ? m[1] : s;
    return vEmail(addr).ok ? good(s) : bad("Enter a valid sender email");
};
const vHost = (v) => {
    const s = String(v ?? "").trim();
    if (!/^[A-Za-z0-9]([A-Za-z0-9.\-]{0,251}[A-Za-z0-9])?$/.test(s) && !/^[0-9a-fA-F:]+$/.test(s)) return bad("Enter a valid host name or IP address");
    return good(s);
};
const vBindHost = (v) => {
    const s = String(v ?? "").trim();
    if (s === "0.0.0.0" || s === "::" || s === "localhost") return good(s);
    return vHost(s);
};
function vUrl({ allowPath = true, allowLocal = true } = {}) {
    return (v) => {
        const s = String(v ?? "").trim();
        let u;
        try {
            u = new URL(s);
        } catch {
            return bad("Enter a full URL, e.g. https://flux.example.com");
        }
        if (!["http:", "https:"].includes(u.protocol)) return bad("Only http:// or https:// URLs are allowed");
        if (u.username || u.password) return bad("The URL must not contain a user name or password");
        if (u.search || u.hash) return bad("Remove the query string / fragment");
        if (!allowPath && u.pathname !== "/") return bad("Use the origin only (no path)");
        if (!allowLocal && /^(localhost|127\.|0\.0\.0\.0)/.test(u.hostname)) return bad("A local address cannot be used here");
        return good(allowPath ? s.replace(/\/+$/, "") : u.origin);
    };
}
const vOrigins = (v) => {
    const parts = String(v ?? "")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
    const out = [];
    for (const p of parts) {
        if (p === "*") return bad("A wildcard origin is not allowed (credentials are enabled)");
        const r = vUrl({ allowPath: false })(p);
        if (!r.ok) return bad(`"${p}": ${r.error}`);
        out.push(r.value);
    }
    return good([...new Set(out)].join(","));
};
const vExtList = (v) => {
    const parts = String(v ?? "")
        .split(",")
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean);
    if (!parts.length) return bad("Add at least one extension");
    for (const p of parts) if (!/^\.[a-z0-9]{1,8}$/.test(p)) return bad(`"${p}" is not a valid extension (use e.g. .mkv)`);
    return good([...new Set(parts)].join(","));
};
const vDuration = (v) => {
    const s = String(v ?? "").trim();
    if (!/^\d{1,6}\s*(ms|s|m|h|d|w|y)?$/i.test(s)) return bad('Use a duration like "15m", "7d" or "30d"');
    const m = s.match(/^(\d+)\s*(ms|s|m|h|d|w|y)?$/i);
    const n = parseInt(m[1], 10);
    const unit = (m[2] || "s").toLowerCase();
    const sec = n * { ms: 0.001, s: 1, m: 60, h: 3600, d: 86400, w: 604800, y: 31536000 }[unit];
    if (sec < 60) return bad("Must be at least 1 minute");
    if (sec > 366 * 86400) return bad("Must be at most 1 year");
    return good(s.replace(/\s+/g, ""));
};
const vTimezone = (v) => {
    const s = String(v ?? "").trim();
    try {
        new Intl.DateTimeFormat("en-US", { timeZone: s });
        return good(s);
    } catch {
        return bad("Unknown time zone (use an IANA name such as Asia/Dhaka)");
    }
};
const vLocale = (v) => {
    const s = String(v ?? "").trim();
    return /^[a-z]{2}(-[A-Z]{2})?$/.test(s) ? good(s) : bad("Use a language code like en-US");
};

// Directory that FLUX will create / write into. Refuses roots and OS directories.
const FORBIDDEN_DIRS = ["/", "/bin", "/boot", "/dev", "/etc", "/lib", "/lib64", "/proc", "/root", "/run", "/sbin", "/sys", "/usr", "/var", "/windows", "/windows/system32", "/program files", "/program files (x86)"];
function vDir(v) {
    const raw = String(v ?? "").trim();
    if (!raw || raw.includes("\0")) return bad("Enter a directory path");
    if (raw.length > 500) return bad("Path is too long");
    const abs = path.resolve(raw);
    const norm = abs.replace(/\\/g, "/").replace(/^[a-zA-Z]:/, "").replace(/\/+$/, "").toLowerCase() || "/";
    if (FORBIDDEN_DIRS.includes(norm)) return bad("That is an operating-system directory — choose a dedicated folder");
    return good(raw);
}
function vFilePath(v) {
    const raw = String(v ?? "").trim();
    if (!raw || raw.includes("\0") || raw.length > 500) return bad("Enter a file path");
    return good(raw);
}
/** Writable-directory probe used on save (separate from the sync validator). */
function probeWritableDir(dir) {
    try {
        const abs = path.resolve(dir);
        fs.mkdirSync(abs, { recursive: true });
        fs.accessSync(abs, fs.constants.W_OK);
        return null;
    } catch (e) {
        return `FLUX cannot write to that directory (${e.code || e.message})`;
    }
}

function vServiceAccount(v) {
    let text = String(v ?? "").trim();
    if (!text) return bad("Upload a service-account JSON file");
    if (!text.startsWith("{")) {
        try {
            text = Buffer.from(text, "base64").toString("utf-8");
        } catch {
            return bad("Not valid JSON");
        }
    }
    let j;
    try {
        j = JSON.parse(text);
    } catch {
        return bad("The file is not valid JSON");
    }
    if (j.type !== "service_account") return bad('Not a Firebase service-account file (type must be "service_account")');
    if (!j.project_id || !j.client_email) return bad("project_id or client_email is missing");
    if (typeof j.private_key !== "string" || !/BEGIN [A-Z ]*PRIVATE KEY/.test(j.private_key)) return bad("The private key is missing or malformed");
    return good(JSON.stringify(j)); // canonical single-line JSON
}

// ─── General ─────────────────────────────────────────────────────────────────
def("SERVER_NAME", { category: "general", label: "Server name", validate: vString(60), default: "FLUX" });
def("SERVER_DESCRIPTION", { category: "general", label: "Server description", validate: vString(200), default: "" });
def("TMDB_LANGUAGE", { category: "general", label: "Default language", validate: vLocale, default: "en-US" });
def("EMAIL_TIMEZONE", { category: "general", label: "Timezone", validate: vTimezone });

// ─── Server ──────────────────────────────────────────────────────────────────
def("PORT", { category: "server", kind: "int", label: "Server port", validate: vInt(1, 65535), apply: "restart", policy: "env-first", default: "5000" });
def("SERVER_HOST", { category: "server", label: "Server hostname", validate: vBindHost, apply: "restart", policy: "env-first", default: "0.0.0.0" });
def("SERVER_BASE_URL", { category: "server", kind: "url", label: "Public URL", validate: vUrl({ allowPath: true }) });
def("ALLOWED_ORIGINS", { category: "server", kind: "list", label: "Allowed origins", validate: vOrigins });
def("SHUTDOWN_GRACE_MS", { category: "advanced", kind: "int", label: "Shutdown grace period", validate: vInt(0, 600000), apply: "restart", policy: "reserved", default: "2000" });

// ─── Streaming / HLS ─────────────────────────────────────────────────────────
def("HLS_SEGMENT_DURATION", { category: "streaming", kind: "int", label: "HLS segment length", validate: vInt(1, 30), apply: "restart", default: "4" });
def("HLS_TEMP_DIR", { category: "streaming", kind: "path", label: "Temporary transcoding directory", validate: vDir, apply: "restart", policy: "env-first" });
def("MAX_TEMP_MB", { category: "streaming", kind: "int", label: "Maximum temporary storage (MB)", validate: vInt(256, 4194304), default: "4096" });
def("MAX_SESSIONS", { category: "streaming", kind: "int", label: "Maximum concurrent transcodes", validate: vInt(1, 64), default: "10" });
def("SESSION_TIMEOUT_MS", { category: "streaming", kind: "int", label: "Session idle timeout (ms)", validate: vInt(30000, 86400000), default: "1200000" });
def("HLS_WARMUP_SEGMENTS", { category: "streaming", kind: "int", label: "Warm-up segments", validate: vInt(0, 10), default: "2" });
def("SEGMENT_KEEP_SECONDS", { category: "streaming", kind: "int", label: "Seek-back segments kept (seconds)", validate: vInt(0, 3600), default: "60" });
def("CLEANUP_INTERVAL_MS", { category: "streaming", kind: "int", label: "Cleanup interval (ms)", validate: vInt(5000, 3600000), apply: "restart", default: "30000" });
def("ORPHAN_AGE_MS", { category: "streaming", kind: "int", label: "Orphan folder age (ms)", validate: vInt(60000, 86400000), default: "600000" });
def("ENABLE_MULTI_QUALITY", { category: "streaming", kind: "bool", label: "Multi-quality streaming", validate: vBool01, apply: "restart", default: "1" });
def("HWACCEL", { category: "streaming", kind: "enum", label: "Hardware acceleration", validate: vEnum(["qsv", "vaapi", "nvenc", "amf", "videotoolbox", "v4l2m2m", "cpu"]), apply: "live" });
def("TRANSCODE_PREFERENCE", { category: "streaming", kind: "enum", label: "Transcoding preference", validate: vEnum(["auto", "cpu"]), default: "auto" });
def("PREFER_DIRECT_PLAY", { category: "streaming", kind: "bool", label: "Prefer direct play", validate: vBool, default: "true" });

// ─── Storage / cache / file types ────────────────────────────────────────────
def("VIDEO_EXTENSIONS", { category: "storage", kind: "list", label: "Video file types", validate: vExtList, apply: "restart", default: ".mp4,.mkv,.avi,.mov,.wmv,.flv,.webm,.m4v,.ts,.m2ts" });
def("SUBTITLE_EXTENSIONS", { category: "storage", kind: "list", label: "Subtitle file types", validate: vExtList, apply: "restart", default: ".srt,.vtt,.ass,.ssa" });
def("CACHE_TTL_MS", { category: "storage", kind: "int", label: "Scan cache lifetime (ms)", validate: vInt(0, 86400000), apply: "restart", default: "300000" });
def("FFPROBE_CACHE_FILE", { category: "storage", kind: "path", label: "FFprobe cache file", validate: vFilePath, apply: "restart", policy: "env-first" });
def("STORAGE_CHECK_INTERVAL_MS", { category: "storage", kind: "int", label: "Storage check interval (ms)", validate: vInt(60000, 86400000), apply: "restart", default: "1800000" });
def("STORAGE_ALERT_PERCENT", { category: "storage", kind: "float", label: "Alert when disk is this % full", validate: vFloat(1, 100), apply: "restart", default: "90" });
def("STORAGE_ALERT_MIN_FREE_GB", { category: "storage", kind: "float", label: "Alert when free space is below (GB)", validate: vFloat(0, 100000), apply: "restart", default: "20" });
def("STORAGE_ALERT_COOLDOWN_MS", { category: "storage", kind: "int", label: "Alert cooldown (ms)", validate: vInt(60000, 2592000000), apply: "restart", default: "86400000" });

// ─── Email ───────────────────────────────────────────────────────────────────
def("EMAIL_PROVIDER", { category: "email", group: "email", kind: "enum", label: "Email provider", validate: vEnum(["smtp", "resend"]) });
def("SMTP_HOST", { category: "email", group: "email", label: "SMTP host", validate: vHost });
def("SMTP_PORT", { category: "email", group: "email", kind: "int", label: "SMTP port", validate: vInt(1, 65535), default: "587" });
def("SMTP_USER", { category: "email", group: "email", label: "SMTP username", validate: vString(254) });
def("SMTP_PASS", { category: "email", group: "email", kind: "secret", secret: true, label: "SMTP password", validate: vSecret(1, 1024) });
def("SMTP_SECURITY", { category: "email", group: "email", kind: "enum", label: "Connection security", validate: vEnum(["starttls", "ssl", "none"]), default: "starttls" });
def("SMTP_FROM", { category: "email", group: "email", label: "Sender email", validate: vSender });
def("RESEND_API_KEY", { category: "email", group: "email", kind: "secret", secret: true, label: "Resend API key", validate: vSecret(8) });
def("RESEND_FROM", { category: "email", group: "email", label: "Resend sender", validate: vSender });
def("RESEND_ACCOUNT_EMAIL", { category: "email", group: "email", label: "Resend account email", validate: vEmail, apply: "live" });
def("EMAIL_FROM_NAME", { category: "email", group: "email", label: "Sender name", validate: vString(60) });
def("EMAIL_VERIFICATION_ENABLED", { category: "email", kind: "bool", label: "Email verification", validate: vBool, default: "true" });
def("EMAIL_PASSWORD_RECOVERY_ENABLED", { category: "email", kind: "bool", label: "Password recovery", validate: vBool, default: "true" });
def("EMAIL_NOTIFICATIONS_ENABLED", { category: "email", kind: "bool", label: "Email notifications", validate: vBool, default: "true" });

// ─── Metadata & providers ────────────────────────────────────────────────────
def("TMDB_API_KEY", { category: "metadata", group: "tmdb", kind: "secret", secret: true, label: "TMDB API key", validate: vSecret(16) });
def("TMDB_READ_ACCESS_TOKEN", { category: "metadata", group: "tmdb", kind: "secret", secret: true, label: "TMDB read access token", validate: vSecret(40) });
def("OMDB_API_KEY", { category: "metadata", group: "omdb", kind: "secret", secret: true, label: "OMDb API key", validate: vSecret(6) });
def("SUBSOURCE_API", { category: "metadata", group: "subsource", kind: "secret", secret: true, label: "SubSource API key", validate: vSecret(8), apply: "restart" });
def("IMGBB_API_KEY", { category: "metadata", group: "imgbb", kind: "secret", secret: true, label: "ImgBB API key", validate: vSecret(16) });
def("YOUTUBE_API_KEY", { category: "metadata", group: "youtube", kind: "secret", secret: true, label: "YouTube API key", validate: vSecret(16), apply: "restart" });
def("LOGO_DEV_SECRET_KEY", { category: "metadata", group: "logodev", kind: "secret", secret: true, label: "Logo.dev secret key", validate: vSecret(8), policy: "reserved" });

// ─── Authentication ──────────────────────────────────────────────────────────
def("GOOGLE_CLIENT_ID", { category: "authentication", group: "google", label: "Google client ID", validate: vString(300), apply: "live" });
def("GOOGLE_CLIENT_SECRET", { category: "authentication", group: "google", kind: "secret", secret: true, label: "Google client secret", validate: vSecret(8) });
def("GOOGLE_CALLBACK_URL", { category: "authentication", group: "google", kind: "url", label: "Google callback URL", validate: vUrl({ allowPath: true }) });
def("AUTH_PASSWORD_LOGIN_ENABLED", { category: "authentication", kind: "bool", label: "Email and password login", validate: vBool, default: "true" });
def("AUTH_GOOGLE_LOGIN_ENABLED", { category: "authentication", kind: "bool", label: "Google login", validate: vBool, default: "true" });
def("AUTH_EMAIL_VERIFICATION_REQUIRED", { category: "authentication", kind: "bool", label: "Email verification requirement", validate: vBool, default: "true" });
def("AUTH_REGISTRATION_ENABLED", { category: "authentication", kind: "bool", label: "New user registration", validate: vBool, default: "true" });
def("JWT_EXPIRES_IN", { category: "advanced", kind: "duration", label: "Access token lifetime", validate: vDuration, apply: "restart", default: "15m" });
def("REFRESH_TOKEN_EXPIRES_IN", { category: "advanced", kind: "duration", label: "Refresh token lifetime", validate: vDuration, apply: "restart", default: "30d" });
def("ADMIN_EMAIL", { category: "authentication", label: "Administrator email", validate: vEmail, policy: "env-only", apply: "live" });
def("JWT_SECRET", { category: "security", kind: "secret", secret: true, label: "JWT signing secret", validate: vSecret(32), policy: "env-only", apply: "restart" });
def("DATABASE_URL", { category: "advanced", label: "Database", validate: vString(500), policy: "env-only", apply: "restart", secret: true });

// ─── Notifications ───────────────────────────────────────────────────────────
def("FIREBASE_SERVICE_ACCOUNT_JSON", { category: "notifications", group: "firebase", kind: "json-secret", secret: true, label: "Firebase service account", validate: vServiceAccount });
def("FIREBASE_SERVICE_ACCOUNT_PATH", { category: "notifications", group: "firebase", kind: "path", label: "Firebase service-account file", validate: vFilePath, policy: "env-only" });
def("NOTIFICATION_RETENTION_DAYS", { category: "notifications", kind: "int", label: "Keep read notifications (days)", validate: vInt(1, 3650), apply: "restart", default: "90" });
def("PUSH_STALE_DEVICE_DAYS", { category: "notifications", kind: "int", label: "Delete inactive devices after (days)", validate: vInt(1, 3650), apply: "restart", default: "60" });
def("NOTIFY_NEW_DEVICE_SIGNIN", { category: "notifications", kind: "bool", label: "New device sign-in", validate: vBool, default: "true" });
def("NOTIFY_NEW_MEDIA", { category: "notifications", kind: "bool", label: "New media available", validate: vBool, default: "true" });
def("NOTIFY_LOW_STORAGE", { category: "notifications", kind: "bool", label: "Low storage warning", validate: vBool, default: "true" });
def("NOTIFY_ANNOUNCEMENTS", { category: "notifications", kind: "bool", label: "Administrator announcements", validate: vBool, default: "true" });

// ─── Network trust (read once at boot; environment only) ─────────────────────
def("TRUST_PROXY", { category: "server", label: "Trusted proxies", validate: vString(200), policy: "env-only", apply: "restart", default: "loopback, linklocal, uniquelocal" });

// ─── Reserved (documented in .env-stracture, no consumer in the current code) ─
def("GOOGLE_DRIVE_CLIENT_ID", { category: "advanced", label: "Google Drive client ID (experimental)", validate: vString(300), policy: "reserved" });
def("GOOGLE_DRIVE_CLIENT_SECRET", { category: "advanced", kind: "secret", secret: true, label: "Google Drive client secret (experimental)", validate: vSecret(8), policy: "reserved" });
def("GOOGLE_DRIVE_REDIRECT_URI", { category: "advanced", kind: "url", label: "Google Drive redirect URI (experimental)", validate: vUrl(), policy: "reserved" });

const BY_KEY = new Map(REGISTRY.map((r) => [r.key, r]));
// Keys whose existence in the environment is meaningful but which the dashboard can never write.
const isEditable = (r) => r.policy !== "env-only" && r.policy !== "reserved";

module.exports = { REGISTRY, BY_KEY, GROUPS, CATEGORIES, isEditable, isPlaceholder, probeWritableDir, validators: { vEmail, vUrl, vOrigins, vServiceAccount, vSecret } };
