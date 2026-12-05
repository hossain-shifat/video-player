"use strict";

/**
 * config/envExample.js — builds the ".env.example" for people who prefer to configure FLUX by hand.
 * Generated from the same registry the dashboard uses, so it can never drift: every variable FLUX understands is
 * listed (no values), grouped, with one line of explanation. Served by GET /api/setup/env-example and saved as
 * server/.env.example by `node scripts/configAdmin.js env-example`.
 */
const { REGISTRY } = require("./configRegistry");

const WHAT = {
    PORT: "Port the server listens on", SERVER_HOST: "Network interface to bind (0.0.0.0 = all)", SERVER_BASE_URL: "Public address, e.g. https://flux.example.com (blank = local network only)",
    ALLOWED_ORIGINS: "Extra browser addresses allowed to call the API (this server's own addresses are always allowed)", TRUST_PROXY: "Proxies whose X-Forwarded-* headers are believed",
    VIDEO_EXTENSIONS: "Video file types FLUX scans, e.g. .mp4,.mkv", SUBTITLE_EXTENSIONS: "Subtitle file types, e.g. .srt,.vtt", TMDB_LANGUAGE: "Language of titles/descriptions, e.g. en-US",
    TMDB_API_KEY: "themoviedb.org → Settings → API → API Key (v3)", TMDB_READ_ACCESS_TOKEN: "themoviedb.org → Settings → API → Read Access Token (v4) — either TMDB value is enough",
    OMDB_API_KEY: "omdbapi.com/apikey.aspx (free)", SUBSOURCE_API: "SubSource subtitle search key", IMGBB_API_KEY: "imgbb.com API key (avatar uploads)", YOUTUBE_API_KEY: "Google Cloud → YouTube Data API v3 key (trailers)",
    LOGO_DEV_SECRET_KEY: "Reserved — not used by this version",
    HLS_SEGMENT_DURATION: "Seconds per streaming segment (default 4)", HLS_TEMP_DIR: "Folder for temporary streaming files (default server/data/hls-temp)", MAX_TEMP_MB: "Disk limit for temporary files (default 4096)",
    MAX_SESSIONS: "Maximum simultaneous transcodes (default 10)", SESSION_TIMEOUT_MS: "Idle time before a transcode stops, ms (default 1200000)", HLS_WARMUP_SEGMENTS: "Segments prepared before playback starts (default 2)",
    SEGMENT_KEEP_SECONDS: "Seconds of past video kept for seeking back (default 60)", CLEANUP_INTERVAL_MS: "How often temp files are swept, ms (default 30000)", ORPHAN_AGE_MS: "Age before an abandoned temp folder is deleted, ms (default 600000)",
    ENABLE_MULTI_QUALITY: "1 = offer several resolutions", HWACCEL: "Force hardware encoder: qsv | vaapi | nvenc | amf | videotoolbox | v4l2m2m | cpu (blank = auto-detect)",
    CACHE_TTL_MS: "How long library scan results are cached, ms (default 300000)", FFPROBE_CACHE_FILE: "Optional file for the FFprobe cache",
    STORAGE_CHECK_INTERVAL_MS: "Disk-space check interval, ms", STORAGE_ALERT_PERCENT: "Warn when a disk is this % full", STORAGE_ALERT_MIN_FREE_GB: "Warn when free space is below this many GB", STORAGE_ALERT_COOLDOWN_MS: "Minimum time between repeated warnings, ms",
    EMAIL_PROVIDER: "smtp or resend (blank = SMTP if SMTP_HOST is set, else Resend)", SMTP_HOST: "Mail server, e.g. smtp.gmail.com", SMTP_PORT: "Usually 587 (STARTTLS) or 465 (SSL)", SMTP_USER: "SMTP login", SMTP_PASS: "SMTP password (Gmail: an App Password)",
    SMTP_SECURITY: "starttls | ssl | none", SMTP_FROM: "Sender address, e.g. no-reply@example.com", RESEND_API_KEY: "resend.com API key", RESEND_ACCOUNT_EMAIL: "The email you signed in to Resend with. Without a verified domain Resend only delivers to it, so FLUX sends every code there", RESEND_FROM: "Sender on a domain verified in Resend, e.g. FLUX <no-reply@example.com>", EMAIL_FROM_NAME: "Sender display name", EMAIL_TIMEZONE: "Time zone used in emails, e.g. Asia/Dhaka",
    GOOGLE_CLIENT_ID: "Google Cloud → Credentials → OAuth client ID", GOOGLE_CLIENT_SECRET: "…its secret", GOOGLE_CALLBACK_URL: "Must match the redirect URI in Google, e.g. http://192.168.1.20:5000/auth/google/callback",
    JWT_SECRET: "REQUIRED for production: a long random string (openssl rand -base64 48). Changing it signs everyone out", JWT_EXPIRES_IN: "Access token lifetime, e.g. 15m", REFRESH_TOKEN_EXPIRES_IN: "Refresh token lifetime, e.g. 30d",
    ADMIN_EMAIL: "The ONE email allowed to become the first administrator (blank = the setup wizard asks)", DATABASE_URL: "Blank = server/data/flux-auth.db (created automatically)",
    FIREBASE_SERVICE_ACCOUNT_JSON: "Service-account JSON as one line or base64 (Docker-friendly)", FIREBASE_SERVICE_ACCOUNT_PATH: "…or a path to the JSON file", NOTIFICATION_RETENTION_DAYS: "Keep read notifications this many days", PUSH_STALE_DEVICE_DAYS: "Delete devices unseen for this many days",
    SHUTDOWN_GRACE_MS: "Reserved — not used by this version", GOOGLE_DRIVE_CLIENT_ID: "Experimental / reserved", GOOGLE_DRIVE_CLIENT_SECRET: "Experimental / reserved", GOOGLE_DRIVE_REDIRECT_URI: "Experimental / reserved",
};
const ORDER = [
    ["Core server", ["PORT", "SERVER_HOST", "SERVER_BASE_URL", "ALLOWED_ORIGINS", "TRUST_PROXY", "DATABASE_URL"]],
    ["Security (set these for any real deployment)", ["JWT_SECRET", "JWT_EXPIRES_IN", "REFRESH_TOKEN_EXPIRES_IN", "ADMIN_EMAIL"]],
    ["Email (verification codes, password reset)", ["EMAIL_PROVIDER", "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_SECURITY", "SMTP_FROM", "RESEND_API_KEY", "RESEND_FROM", "RESEND_ACCOUNT_EMAIL", "EMAIL_FROM_NAME", "EMAIL_TIMEZONE"]],
    ["Posters, descriptions and other metadata", ["TMDB_API_KEY", "TMDB_READ_ACCESS_TOKEN", "TMDB_LANGUAGE", "OMDB_API_KEY", "SUBSOURCE_API", "IMGBB_API_KEY", "YOUTUBE_API_KEY", "LOGO_DEV_SECRET_KEY"]],
    ["Google sign-in", ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_CALLBACK_URL"]],
    ["Push notifications (Firebase)", ["FIREBASE_SERVICE_ACCOUNT_JSON", "FIREBASE_SERVICE_ACCOUNT_PATH", "NOTIFICATION_RETENTION_DAYS", "PUSH_STALE_DEVICE_DAYS"]],
    ["Streaming", ["HLS_SEGMENT_DURATION", "HLS_TEMP_DIR", "MAX_TEMP_MB", "MAX_SESSIONS", "SESSION_TIMEOUT_MS", "HLS_WARMUP_SEGMENTS", "SEGMENT_KEEP_SECONDS", "CLEANUP_INTERVAL_MS", "ORPHAN_AGE_MS", "ENABLE_MULTI_QUALITY", "HWACCEL"]],
    ["Library and storage", ["VIDEO_EXTENSIONS", "SUBTITLE_EXTENSIONS", "CACHE_TTL_MS", "FFPROBE_CACHE_FILE", "STORAGE_CHECK_INTERVAL_MS", "STORAGE_ALERT_PERCENT", "STORAGE_ALERT_MIN_FREE_GB", "STORAGE_ALERT_COOLDOWN_MS"]],
    ["Reserved (documented, not used by this version)", ["SHUTDOWN_GRACE_MS", "GOOGLE_DRIVE_CLIENT_ID", "GOOGLE_DRIVE_CLIENT_SECRET", "GOOGLE_DRIVE_REDIRECT_URI"]],
];

function build() {
    const known = new Set(REGISTRY.map((r) => r.key));
    const out = [
        "# FLUX — environment template (every variable FLUX understands, no values).",
        "# Copy this file to  server/.env  and fill in only what you need. Everything is optional except JWT_SECRET for real deployments.",
        "# Lines starting with # are ignored. Full guide: ENV-SETUP-GUIDE.md",
        "# You do NOT need this file at all if you use the setup wizard — it stores your answers encrypted inside FLUX.",
        "",
    ];
    for (const [title, keys] of ORDER) {
        out.push(`# ─── ${title} ${"─".repeat(Math.max(4, 70 - title.length))}`);
        for (const k of keys) {
            if (!known.has(k) && !["DATABASE_URL"].includes(k)) continue;
            out.push(`# ${WHAT[k] || k}`, `${k}=`, "");
        }
    }
    out.push("# ─── Other (rarely needed) " + "─".repeat(46));
    for (const [k, w] of [["FFMPEG_PATH", "Full path to ffmpeg if it is not on PATH"], ["FFPROBE_PATH", "Full path to ffprobe if it is not on PATH"], ["APP_URL", "Address used in links inside emails"], ["SUPPORT_EMAIL", "Shown in emails"], ["ADMIN_SKIP_EMAIL_VERIFICATION", "true = skip the e-mail code for ADMIN_EMAIL (development only)"], ["FLUX_MASTER_KEY", "Encryption key for stored credentials (blank = FLUX creates server/secrets/config-master.key)"], ["FLUX_MASTER_KEY_FILE", "Custom location of that key file"]]) out.push(`# ${w}`, `${k}=`, "");
    return out.join("\n");
}
module.exports = { build };
