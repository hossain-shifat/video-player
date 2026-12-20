#!/usr/bin/env node
/**
 * assets/tools/frame-screenshots.mjs
 *
 * Puts your OWN screenshots of FLUX (taken from your running server, with your
 * real library posters) into laptop / tablet / phone frames and writes SVG
 * images for the README. No dependencies: plain Node 18+.
 *
 * Usage:
 *   node assets/tools/frame-screenshots.mjs <screenshots-dir> [output-dir]
 *
 * Put PNG or JPG files in <screenshots-dir> with these names (all optional;
 * a layout is skipped when its files are missing):
 *   Desktop 1440x900 : home_d, home_rows_d, details_d, player_d, dash_d, dash_users
 *   Tablet  820x1180 : home_t, home_rows_t, details_t
 *   Phone   390x844  : home_m, home_rows_m, details_m
 *   Phone landscape 844x390 : player_ml
 *
 * Output (default assets): showcase.svg home.svg browse.svg details.svg
 *                               player.svg dashboard.svg mobile.svg
 * Tip: use JPG screenshots to keep the SVG files small.
 * The README links to .jpg files, so after running this script either change
 * those links to the generated .svg files or export each SVG to a JPG with the
 * same name (see CONTRIBUTING.md, section 9.11).
 */
import fs from "node:fs";
import path from "node:path";

const [, , SRC, OUT = "assets"] = process.argv;
if (!SRC) { console.error("Usage: node assets/tools/frame-screenshots.mjs <screenshots-dir> [output-dir]"); process.exit(1); }
fs.mkdirSync(OUT, { recursive: true });

const FONT = "Inter, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
let defs = [], n = 0;
const uid = (p) => `${p}${++n}`;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const lin = (stops) => { const i = uid("l"); defs.push(`<linearGradient id="${i}" x1="0" y1="0" x2="1" y2="1">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join("")}</linearGradient>`); return `url(#${i})`; };
const rad = (stops, cx = .5, cy = .5, r = .5) => { const i = uid("r"); defs.push(`<radialGradient id="${i}" cx="${cx}" cy="${cy}" r="${r}">${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join("")}</radialGradient>`); return `url(#${i})`; };
const rect = (x, y, w, h, f, rx = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${f}"/>`;
const text = (x, y, s, size, f, w = 400, e = "") => `<text x="${x}" y="${y}" font-size="${size}" font-weight="${w}" fill="${f}" ${e}>${esc(s)}</text>`;

// --- read image size from PNG / JPEG headers (no dependencies)
function size(buf) {
    if (buf.readUInt32BE(0) === 0x89504e47) return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
    let i = 2;
    while (i < buf.length) { if (buf[i] !== 0xff) { i++; continue; } const m = buf[i + 1]; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)]; i += 2 + buf.readUInt16BE(i + 2); }
    throw new Error("Unsupported image");
}
const load = (name) => {
    for (const ext of ["png", "jpg", "jpeg"]) {
        const f = path.join(SRC, `${name}.${ext}`);
        if (fs.existsSync(f)) { const b = fs.readFileSync(f); return { uri: `data:image/${ext === "png" ? "png" : "jpeg"};base64,${b.toString("base64")}`, size: size(b) }; }
    }
    return null;
};
const place = (name, x, y, w, h, rx = 0) => {
    const im = load(name); if (!im) return rect(x, y, w, h, "#0a0b0f", rx);
    const c = uid("c"); defs.push(`<clipPath id="${c}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/></clipPath>`);
    return rect(x, y, w, h, "#0a0b0f", rx) + `<image href="${im.uri}" x="${x}" y="${y}" width="${w}" height="${(w * im.size[1]) / im.size[0]}" preserveAspectRatio="none" clip-path="url(#${c})"/>`;
};
const silver = () => lin([[0, "#ebe9e3"], [.5, "#cfcdc6"], [1, "#aeaca5"]]);
const shadow = (cx, y, rx, ry = 16, op = .5) => `<ellipse cx="${cx}" cy="${y}" rx="${rx}" ry="${ry}" fill="${rad([[0, "#000", op], [1, "#000", 0]])}"/>`;
const rot = (s, d, cx, cy) => `<g transform="rotate(${d} ${cx} ${cy})">${s}</g>`;
const laptop = (x, y, w, name) => {
    const sw = w - 28, sh = sw * .625, lh = sh + 28, by = y + lh;
    return shadow(x + w / 2, by + 4, w * .55) + rect(x, y, w, lh, silver(), 18) + rect(x + 5, y + 5, w - 10, lh - 10, "#08090c", 14) + place(name, x + 14, y + 14, sw, sh, 6) +
        `<path d="M${x - w * .045},${by} H${x + w * 1.045} L${x + w * 1.03},${by + 10} Q${x + w * 1.025},${by + 16} ${x + w},${by + 16} H${x} Q${x - w * .025},${by + 16} ${x - w * .03},${by + 10}Z" fill="${silver()}"/>` + rect(x + w * .43, by, w * .14, 5, "#9c9a94", 2.5);
};
const tablet = (x, y, w, name) => { const h = (w - 24) * (1180 / 820) + 24; return shadow(x + w / 2, y + h + 14, w * .5, 14) + rect(x, y, w, h, silver(), w * .085) + rect(x + 5, y + 5, w - 10, h - 10, "#08090c", w * .075) + place(name, x + 12, y + 12, w - 24, h - 24, w * .06); };
const phone = (x, y, w, name) => { const h = (w - 18) * (844 / 390) + 18; return shadow(x + w / 2, y + h + 12, w * .45, 12, .55) + rect(x, y, w, h, silver(), w * .17) + rect(x + 4, y + 4, w - 8, h - 8, "#050607", w * .15) + rect(x + 9, y + 9, w - 18, h - 18, "#0a0b0f", w * .125) + place(name, x + 9, y + 9, w - 18, h - 18) + rect(x + w / 2 - w * .14, y + 9 + w * .04, w * .28, w * .075, "#000", w * .04); };
const phoneL = (x, y, w, name) => { const h = (w - 18) * (390 / 844) + 18; return shadow(x + w / 2, y + h + 12, w * .45, 12, .55) + rect(x, y, w, h, silver(), h * .17) + rect(x + 4, y + 4, w - 8, h - 8, "#050607", h * .15) + rect(x + 9, y + 9, w - 18, h - 18, "#0a0b0f", h * .125) + place(name, x + 9, y + 9, w - 18, h - 18, h * .1) + rect(x + 9 + h * .03, y + h / 2 - h * .12, h * .075, h * .24, "#000", h * .04); };
const bg = (glow = "#e0314b", glow2 = "#3b9cff") => rect(0, 0, 1600, 1000, rad([[0, "#1c1e25", 1], [1, "#07080a", 1]], .55, .4, .9)) + rect(0, 0, 1600, 1000, rad([[0, glow, .38], [1, glow, 0]], .1, 1.05, .75)) + rect(0, 0, 1600, 1000, rad([[0, glow2, .2], [1, glow2, 0]], .98, 0, .6)) + `<ellipse cx="800" cy="960" rx="760" ry="70" fill="${rad([[0, glow, .22], [1, glow, 0]])}"/>`;
const head = (pre, acc, post, sub) => `<circle cx="104" cy="86" r="4" fill="#e0314b"/>` + text(118, 92, "FLUX", 15, "#9aa0ae", 600, 'letter-spacing="5"') + `<text x="100" y="158" font-size="58" font-weight="800" fill="#fff" letter-spacing="-1.5">${esc(pre)}<tspan fill="#e0314b">${esc(acc)}</tspan>${esc(post)}</text>` + text(100, 196, sub, 20, "#9aa0ae");
const chips = (labels) => { let x = 100, s = ""; for (const t of labels) { const w = t.length * 7.6 + 34; s += `<rect x="${x}" y="230" width="${w}" height="32" rx="16" fill="#fff" fill-opacity=".07" stroke="#fff" stroke-opacity=".16"/><circle cx="${x + 16}" cy="246" r="3.5" fill="#e0314b"/>` + text(x + 27, 251, t, 13.5, "#e9ebf1", 500); x += w + 10; } return s; };
const write = (file, body) => { const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000" viewBox="0 0 1600 1000" font-family="${FONT}"><defs>${defs.join("")}</defs>${body}</svg>`; defs = []; fs.writeFileSync(path.join(OUT, file), svg); console.log("wrote", path.join(OUT, file), Math.round(svg.length / 1024) + " KB"); };
const has = (...names) => names.every((n) => load(n));
const trio = (file, h, c, a, b, d) => { if (has(a)) write(file, bg() + h + c + laptop(110, 330, 960, a) + rot(tablet(980, 300, 420, b), 5, 1190, 600) + rot(phone(1350, 470, 200, d), -4, 1450, 700)); };

if (has("details_d", "home_m")) write("showcase.svg", bg() + rot(phone(120, 350, 230, "home_m"), -6, 235, 600) + rot(tablet(1150, 330, 380, "home_t"), 6, 1340, 620) + laptop(330, 250, 900, "details_d") + rot(phoneL(560, 640, 520, "player_ml"), -3, 820, 770));
trio("home.svg", head("Stream ", "your own", " library.", "Movies, series, anime and live TV from your own hardware."), chips(["Direct play and HLS", "Hardware transcoding", "Live TV", "Multi-user"]), "home_d", "home_t", "home_m");
trio("browse.svg", head("Browse by ", "type and genre", "", "Continue watching, categories and rows on every screen."), chips(["Movies", "Series", "Anime", "Categories", "Search"]), "home_rows_d", "home_rows_t", "home_rows_m");
trio("details.svg", head("Rich details, ", "one tap", "", "Ratings, cast and crew, reviews, trailers and resume."), chips(["IMDb and TMDB ratings", "Cast and crew", "Reviews", "Watchlist"]), "details_d", "details_t", "details_m");
if (has("player_d", "player_ml")) write("player.svg", bg() + head("A player that plays ", "everything", "", "Direct play first, HLS and hardware transcoding only when needed.") + chips(["Gestures", "Subtitles and audio tracks", "Chapters", "Speed control", "HW+ transcode"]) + laptop(70, 320, 1000, "player_d") + rot(phoneL(1010, 520, 520, "player_ml"), -5, 1270, 650));
if (has("dash_d", "dash_users")) write("dashboard.svg", bg("#3b9cff", "#e0314b") + head("Every stat, ", "one dashboard", "", "Health, live activity, usage, users, libraries, storage and settings.") + chips(["Live now", "Usage analytics", "Users and approvals", "System health"]) + laptop(60, 320, 900, "dash_d") + rot(laptop(780, 380, 780, "dash_users"), 3, 1170, 700));
if (has("home_m", "player_ml")) write("mobile.svg", bg() + head("Built for ", "every screen", "", "The same app on phones, tablets and desktops.") + chips(["Responsive layouts", "Touch gestures", "Installable PWA"]) + ["home_m", "details_m", "home_rows_m"].map((n, i) => phone(110 + i * 290, 330 + (i % 2) * 30, 240, n)).join("") + rot(phoneL(1010, 560, 500, "player_ml"), -5, 1260, 690));
