import { useEffect, useRef, useState, useMemo } from "react";
import { useNavigate, useSearchParams, Link } from "react-router";
import {
    Play,
    Star,
    Film,
    Tv,
    Clock,
    Calendar,
    Globe,
    Award,
    ChevronDown,
    ChevronUp,
    ChevronLeft,
    ChevronRight,
    Layers,
    Info,
    Hash,
    Clapperboard,
    Volume2,
    BarChart2,
    PlayCircle,
    MoreVertical,
    Link2,
    Languages,
    MapPin,
    DollarSign,
    CalendarClock,
    RefreshCw,
    Plus,
    BellRing,
    Heart,
    Check,
} from "lucide-react";
import { useApi } from "../../../Context/apiContext";
import { useSeasonDetail } from "../../../Hooks/Query/useMedia";
import { useHistory } from "../../../Hooks/Query/useHistory";
import { useEpisodeRating, useEpisodeRatingMutations } from "../../../Hooks/Query/useReviews";
import { useAuth } from "../../../Auth/AuthContext";
import { getMediaById } from "../../../Api";
import { api } from "../../../Api/client";
import MediaDetailsSkeleton from "../../../Components/Media/MediaDetailsSkeleton";
import { useCountdown } from "../../../Components/Media/MediaCard";
import RelatedSections from "../../../Components/Media/RelatedSections";
import { assets } from "../../../Assets/assets";
import CastAndCrew from "../../../Components/Media/CastAndCrew";
import Reviews from "../../../Components/Media/Reviews";
import FloatingActionMenu from "../../../Components/Layout/FloatingActionMenu";
import { TrailerModal, NotInLibraryModal, RemindMe } from "../../../Components/Layout/Modal";
import { routeId } from "../../../Utils/shortId.js";
import { useMediaRouteId } from "../../../Hooks/Query/useMediaRouteId.js";

// ─── Language lookup ──────────────────────────────────────────────────────────
const LANG_NAMES = {
    af: "Afrikaans",
    ar: "Arabic",
    as: "Assamese",
    az: "Azerbaijani",
    be: "Belarusian",
    bg: "Bulgarian",
    bn: "Bengali",
    bo: "Tibetan",
    cs: "Czech",
    cy: "Welsh",
    da: "Danish",
    de: "German",
    el: "Greek",
    en: "English",
    es: "Spanish",
    et: "Estonian",
    eu: "Basque",
    fa: "Persian",
    fi: "Finnish",
    fr: "French",
    gl: "Galician",
    gu: "Gujarati",
    he: "Hebrew",
    hi: "Hindi",
    hr: "Croatian",
    hu: "Hungarian",
    hy: "Armenian",
    id: "Indonesian",
    is: "Icelandic",
    it: "Italian",
    ja: "Japanese",
    ka: "Georgian",
    kn: "Kannada",
    ko: "Korean",
    lt: "Lithuanian",
    lv: "Latvian",
    mk: "Macedonian",
    ml: "Malayalam",
    mn: "Mongolian",
    mr: "Marathi",
    ms: "Malay",
    mt: "Maltese",
    my: "Burmese",
    ne: "Nepali",
    nl: "Dutch",
    no: "Norwegian",
    or: "Odia",
    pa: "Punjabi",
    pl: "Polish",
    ps: "Pashto",
    pt: "Portuguese",
    ro: "Romanian",
    ru: "Russian",
    sa: "Sanskrit",
    sd: "Sindhi",
    si: "Sinhalese",
    sk: "Slovak",
    sl: "Slovenian",
    so: "Somali",
    sq: "Albanian",
    sr: "Serbian",
    sv: "Swedish",
    sw: "Swahili",
    ta: "Tamil",
    te: "Telugu",
    tg: "Tajik",
    th: "Thai",
    tk: "Turkmen",
    tl: "Filipino",
    tr: "Turkish",
    uk: "Ukrainian",
    ur: "Urdu",
    uz: "Uzbek",
    vi: "Vietnamese",
    xh: "Xhosa",
    yi: "Yiddish",
    zh: "Chinese",
    zu: "Zulu",
    "zh-cn": "Chinese (Simplified)",
    "zh-tw": "Chinese (Traditional)",
    "pt-br": "Portuguese (Brazil)",
};

function langName(code) {
    if (!code) return null;
    return LANG_NAMES[code.toLowerCase()] ?? LANG_NAMES[code.split("-")[0]?.toLowerCase()] ?? code;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function fmtRuntime(mins) {
    if (!mins) return null;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
}
function fmtVotes(n) {
    if (!n) return null;
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return n.toLocaleString();
}
function fmtDate(iso) {
    if (!iso) return null;
    try {
        return new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
    } catch {
        return iso;
    }
}

// ── FIX: Budget/Revenue were built as `$${n.toLocaleString()}` — calling
// toLocaleString() with NO locale argument means the browser/OS's own
// default locale decides the number formatting, and on some locales that
// substitutes different grouping/digit conventions that read as "wrong
// currency" next to a hardcoded "$". TMDB documents budget/revenue as
// always USD regardless of the film's origin — pinning both the locale AND
// currency here makes the symbol deterministic (always "$", compact form
// like "$356.0M") no matter what locale the browser/device is set to.
function fmtCurrency(n) {
    if (!n) return null;
    try {
        return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }).format(n);
    } catch {
        return `$${n.toLocaleString("en-US")}`;
    }
}

// ── ADDED: country code → flag emoji, zero-dependency ──────────────────────
// Regional indicator symbols start at U+1F1E6 for 'A' — offsetting each
// letter's char code by the same amount TMDB's 2-letter ISO codes already
// use ('US' → 🇺🇸, 'GB' → 🇬🇧, etc). Used by both the certifications and
// production-companies sections below for a small shared visual signature.
function flagEmoji(countryCode) {
    if (!countryCode || countryCode.length !== 2) return null;
    const points = countryCode
        .toUpperCase()
        .split("")
        .map((c) => 127397 + c.charCodeAt(0));
    return String.fromCodePoint(...points);
}

// ─── Shared primitives ────────────────────────────────────────────────────────
function Badge({ children, className = "", ...rest }) {
    return (
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold ${className}`} {...rest}>
            {children}
        </span>
    );
}
function SectionHeading({ icon: Icon, children }) {
    return (
        <h2 className="text-base sm:text-lg font-semibold text-base-content mb-3 flex items-center gap-2.5">
            <span className="w-1 h-4 rounded-full bg-primary shrink-0" />
            {Icon && <Icon size={18} className="text-primary" />}
            {children}
        </h2>
    );
}
function Divider() {
    return <div className="border-t border-white/5" />;
}

// ─── Rating bar ───────────────────────────────────────────────────────────────
function RatingBar({ rating }) {
    const pct = Math.round((rating / 10) * 100);
    return (
        <div className="h-1.5 bg-base-300 rounded-full overflow-hidden">
            <div className="h-full bg-warning rounded-full" style={{ width: `${pct}%` }} />
        </div>
    );
}

// ─── Cast card ────────────────────────────────────────────────────────────────

// ─── Episode row ──────────────────────────────────────────────────────────────
function EpisodeRow({ ep, onPlay }) {
    return (
        <div className={`flex items-center gap-3 p-2 rounded-lg hover:bg-base-300 group transition-colors${ep.id ? " cursor-pointer" : ""}`} onClick={() => ep.id && onPlay(ep.id)}>
            {ep.still ? (
                <img src={ep.still} alt={ep.title} className="w-20 h-12 object-cover rounded shrink-0" loading="lazy" />
            ) : (
                <div className="w-20 h-12 bg-base-300 rounded shrink-0 flex items-center justify-center">
                    <Play size={16} className="text-base-content/62 group-hover:text-primary transition-colors" />
                </div>
            )}
            <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-base-content line-clamp-1">
                    {ep.episode != null && <span className="text-primary mr-1.5">E{String(ep.episode).padStart(2, "0")}</span>}
                    {ep.title || ep.name}
                </p>
                {ep.overview && <p className="text-xs text-base-content/76 line-clamp-2 mt-0.5">{ep.overview}</p>}
            </div>
            <div className="flex items-center gap-2 shrink-0">
                {ep.rating && (
                    <span className="hidden sm:flex items-center gap-0.5 text-xs text-base-content/72">
                        <Star size={10} className="fill-warning text-warning" /> {ep.rating}
                    </span>
                )}
                {ep.runtime && <span className="text-xs text-base-content/72">{fmtRuntime(ep.runtime)}</span>}
                <Play size={14} className="text-base-content/58 group-hover:text-primary transition-colors" />
            </div>
        </div>
    );
}

// ─── Season accordion ─────────────────────────────────────────────────────────
function SeasonsPanel({ seasons, onPlayEpisode }) {
    const seasonEntries = Object.entries(seasons).sort(([a], [b]) => Number(a) - Number(b));
    const [openSeason, setOpenSeason] = useState(seasonEntries[0]?.[0] ?? null);
    const [showAllEps, setShowAllEps] = useState({});

    return (
        <div className="space-y-3">
            {seasonEntries.map(([num, season]) => {
                const isOpen = openSeason === num;
                const eps = season.episodes || [];
                const showAll = showAllEps[num];
                const visibleEps = showAll ? eps : eps.slice(0, 5);

                return (
                    <div key={num} className="bg-base-200 rounded-xl overflow-hidden border border-white/5">
                        <button className="w-full flex items-center gap-3 p-4 hover:bg-base-300/50 transition-colors text-left" onClick={() => setOpenSeason(isOpen ? null : num)}>
                            {season.poster && <img src={season.poster} alt={season.name} className="w-10 h-14 object-cover rounded shrink-0" loading="lazy" />}
                            <div className="flex-1 min-w-0">
                                <h3 className="font-semibold text-base-content">{season.name || `Season ${num}`}</h3>
                                <p className="text-xs text-base-content/80 mt-0.5">
                                    {season.episodeCount} episode{season.episodeCount !== 1 ? "s" : ""}
                                </p>
                                {season.overview && !isOpen && <p className="text-xs text-base-content/72 line-clamp-1 mt-0.5">{season.overview}</p>}
                            </div>
                            {isOpen ? <ChevronUp size={16} className="text-base-content/72 shrink-0" /> : <ChevronDown size={16} className="text-base-content/72 shrink-0" />}
                        </button>

                        {isOpen && (
                            <div className="px-2 pb-3 space-y-1 border-t border-white/5">
                                {season.overview && <p className="text-xs text-base-content/76 px-2 py-2">{season.overview}</p>}
                                {visibleEps.map((ep) => (
                                    <EpisodeRow key={ep.id || ep.episode} ep={ep} onPlay={onPlayEpisode} />
                                ))}
                                {eps.length > 5 && (
                                    <button
                                        className="w-full text-xs text-primary py-2 hover:underline flex items-center justify-center gap-1 cursor-pointer"
                                        onClick={() => setShowAllEps((p) => ({ ...p, [num]: !p[num] }))}>
                                        {showAllEps[num] ? (
                                            <>
                                                <ChevronUp size={12} /> Show less
                                            </>
                                        ) : (
                                            <>
                                                <ChevronDown size={12} /> Show all {eps.length} episodes
                                            </>
                                        )}
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
    );
}

// ─── Watch-state helpers (history-driven) ─────────────────────────────────────
// History is keyed by the episode FILE id (ep.id). `completed` is the server's
// watched flag; position > 0 without it means partially watched. Episodes with
// no ep.id exist on TMDB only → "missing" (not in library).
function epState(ep, entry) {
    if (!ep?.id) return "missing";
    if (entry?.completed) return "watched";
    if (entry && entry.position > 0) return "progress";
    return "new";
}

function epProgressPct(entry) {
    if (!entry || !entry.duration || !(entry.position > 0)) return 0;
    return Math.max(2, Math.min(100, Math.round((entry.position / entry.duration) * 100)));
}

function seasonStats(season, historyById) {
    const eps = season?.episodes || [];
    const total = Math.max(season?.episodeCount || 0, eps.length);
    const states = eps.map((ep) => epState(ep, historyById.get(ep.id)));
    const watched = states.filter((s) => s === "watched").length;
    while (states.length < total) states.push("missing");
    return { total, watched, missing: states.filter((s) => s === "missing").length, states };
}

// Very long seasons (100+ eps) would overflow the tick strip — collapse into buckets.
function bucketStates(states, max = 48) {
    if (states.length <= max) return states;
    const size = states.length / max;
    return Array.from({ length: max }, (_, i) => {
        const chunk = states.slice(Math.floor(i * size), Math.floor((i + 1) * size));
        if (chunk.every((s) => s === "watched")) return "watched";
        if (chunk.every((s) => s === "missing")) return "missing";
        if (chunk.some((s) => s === "watched" || s === "progress")) return "progress";
        return "new";
    });
}

const TICK_CLASS = {
    watched: "bg-primary",
    progress: "bg-primary/55",
    new: "bg-base-content/20",
    missing: "bg-base-content/10",
};

function fmtShortDate(iso) {
    if (!iso) return null;
    try {
        return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    } catch {
        return iso;
    }
}

// ─── Season tabs (single scrollable row — scales to 8–9+ seasons) ─────────────
// Each tab: numeral, name, watched/total, and a tick strip (one segment per
// episode). The dot next to the name marks the season holding the last-watched episode.
function SeasonTabs({ seasonEntries, selectedNum, lastNum, historyById, seriesTitle, onSelect }) {
    const stripRef = useRef(null);
    const [edge, setEdge] = useState({ left: false, right: false });

    const measure = () => {
        const el = stripRef.current;
        if (!el) return;
        const next = { left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 };
        setEdge((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
    };

    useEffect(() => {
        measure();
        window.addEventListener("resize", measure);
        return () => window.removeEventListener("resize", measure);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [seasonEntries.length]);

    const overflowing = edge.left || edge.right;
    const fade = overflowing ? `linear-gradient(90deg, transparent 0, #000 ${edge.left ? 40 : 0}px, #000 calc(100% - ${edge.right ? 40 : 0}px), transparent 100%)` : undefined;

    return (
        <div>
            <div className="flex items-center justify-between gap-3 mb-3">
                <div className="[&>h2]:mb-0 min-w-0">
                    <SectionHeading icon={Tv}>
                        <span className="truncate">
                            Seasons<span className="font-medium text-base-content/72"> - {seriesTitle}</span>
                        </span>
                        <span className="text-sm font-normal text-base-content/72">({seasonEntries.length})</span>
                    </SectionHeading>
                </div>
                {overflowing && (
                    <div className="flex gap-1.5 shrink-0">
                        <button
                            type="button"
                            aria-label="Scroll seasons left"
                            disabled={!edge.left}
                            onClick={() => stripRef.current?.scrollBy({ left: -480, behavior: "smooth" })}
                            className="w-7 h-7 rounded-md bg-base-300 text-base-content/85 flex items-center justify-center cursor-pointer hover:bg-base-300/70 disabled:opacity-40 disabled:cursor-default transition-colors">
                            <ChevronLeft size={14} />
                        </button>
                        <button
                            type="button"
                            aria-label="Scroll seasons right"
                            disabled={!edge.right}
                            onClick={() => stripRef.current?.scrollBy({ left: 480, behavior: "smooth" })}
                            className="w-7 h-7 rounded-md bg-base-300 text-base-content/85 flex items-center justify-center cursor-pointer hover:bg-base-300/70 disabled:opacity-40 disabled:cursor-default transition-colors">
                            <ChevronRight size={14} />
                        </button>
                    </div>
                )}
            </div>

            <div
                ref={stripRef}
                onScroll={measure}
                className="flex gap-3 overflow-x-auto py-2 px-0.5"
                style={{ scrollbarWidth: "none", msOverflowStyle: "none", WebkitMaskImage: fade, maskImage: fade }}>
                {seasonEntries.map(([num, season]) => {
                    const st = seasonStats(season, historyById);
                    const active = String(selectedNum) === String(num);
                    const isLast = String(lastNum) === String(num);
                    const name = season.name || `Season ${num}`;
                    return (
                        <button
                            key={num}
                            type="button"
                            aria-pressed={active}
                            onClick={() => onSelect(num)}
                            className={`shrink-0 w-[232px] flex flex-col gap-3 p-3 text-left rounded-xl border cursor-pointer transition-colors ${
                                active ? "bg-base-200 border-primary" : "bg-base-100 border-white/10 hover:bg-base-200/60"
                            }`}>
                            <div className="flex items-center gap-3 w-full">
                                <span className={`text-2xl font-extrabold leading-none tracking-tight tabular-nums ${active ? "text-primary" : "text-base-content/35"}`}>
                                    {String(num).padStart(2, "0")}
                                </span>
                                <div className="flex-1 min-w-0">
                                    <span className="flex items-center gap-1.5 text-sm font-semibold text-base-content">
                                        <span className="truncate">{name}</span>
                                        {isLast && <span title="Last watched" className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />}
                                    </span>
                                    <span className="block text-xs text-base-content/70 truncate">
                                        {st.total} episode{st.total !== 1 ? "s" : ""}
                                        {st.missing > 0 ? ` · ${st.missing} missing` : ""}
                                    </span>
                                </div>
                                <span className="text-xs font-semibold tabular-nums text-base-content/70 shrink-0">
                                    {st.watched}/{st.total}
                                </span>
                            </div>
                            <div className="flex gap-0.5 w-full">
                                {bucketStates(st.states).map((s, i) => (
                                    <span key={i} className={`flex-1 h-1.5 rounded-xs ${TICK_CLASS[s]}`} />
                                ))}
                            </div>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}

// ─── Episode item (new design) ────────────────────────────────────────────────
// Fixed right rail (rating · action · status ring) so every row aligns, whatever its state.
function EpisodeItem({ ep, entry, isFirst, isLastWatched, onPlay }) {
    const state = epState(ep, entry);
    const present = state !== "missing";
    const pct = state === "progress" ? epProgressPct(entry) : 0;
    const timeLeft = state === "progress" && ep.runtime && pct ? Math.max(1, Math.round(ep.runtime * (1 - pct / 100))) : null;
    const meta = [fmtShortDate(ep.airDate), ep.runtime ? fmtRuntime(ep.runtime) : null, timeLeft ? `${timeLeft} min left` : null].filter(Boolean).join(" · ");
    const rating = typeof ep.rating === "number" ? ep.rating.toFixed(1) : ep.rating;

    const action =
        state === "progress"
            ? { label: "Resume", cls: "bg-primary text-primary-content border-primary hover:brightness-110" }
            : state === "watched"
              ? { label: "Rewatch", cls: "bg-secondary/15 text-secondary border-secondary/40 hover:bg-secondary/25" }
              : { label: "Play", cls: "bg-accent/15 text-accent border-accent/45 hover:bg-accent/25" };

    const ringLabel = state === "watched" ? "Watched" : state === "progress" ? "In progress" : state === "new" ? "Unwatched" : "Not in library";
    const ringCls =
        state === "watched"
            ? "bg-primary"
            : state === "progress"
              ? "border-[1.5px] border-primary"
              : state === "new"
                ? "border-[1.5px] border-base-content/20"
                : "border-[1.5px] border-dashed border-base-content/20";

    return (
        <div
            className={`flex items-center gap-3 sm:gap-4 px-3 sm:px-4 py-3 transition-colors ${isFirst ? "" : "border-t border-white/5"} ${
                isLastWatched ? "bg-primary/5 shadow-[inset_3px_0_0_var(--color-primary)]" : ""
            } ${present ? "cursor-pointer hover:bg-base-300/40" : ""}`}
            onClick={() => present && onPlay(ep.id)}>
            {/* Still */}
            <div
                className={`relative shrink-0 w-24 sm:w-32 h-[54px] sm:h-[72px] rounded-lg overflow-hidden flex items-center justify-center ${
                    present ? "bg-base-300" : "border border-dashed border-base-content/20"
                }`}
                style={present && !ep.still ? { backgroundImage: "repeating-linear-gradient(135deg, rgba(255,255,255,0.035) 0 2px, transparent 2px 9px)" } : undefined}>
                {!present && <Film size={22} className="text-base-content/40" />}
                {present && ep.still && <img src={ep.still} alt={ep.title || ep.name || ""} className="absolute inset-0 w-full h-full object-cover" loading="lazy" />}
                {state === "progress" && (
                    <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/25">
                        <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
                    </div>
                )}
            </div>

            {/* Text */}
            <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                <div className="flex items-center gap-2 min-w-0">
                    <p className={`text-sm font-semibold truncate min-w-0 ${present ? "text-base-content" : "text-base-content/70"}`}>
                        {ep.episode != null && <span className="text-primary mr-2 tabular-nums">E{String(ep.episode).padStart(2, "0")}</span>}
                        {ep.title || ep.name}
                    </p>
                    {isLastWatched && <span className="shrink-0 px-2 py-0.5 rounded-md text-[11px] font-semibold leading-snug bg-primary text-primary-content">Last watched</span>}
                    {state === "watched" && <span className="shrink-0 px-2 py-0.5 rounded-md text-[11px] font-semibold leading-snug bg-success/15 text-success">Watched</span>}
                </div>
                {meta && <p className="text-xs text-base-content/70 tabular-nums truncate">{meta}</p>}
                <p className={`text-xs sm:text-[13px] truncate ${present ? "text-base-content/78" : "text-base-content/70"}`}>
                    {present ? ep.overview : "Add the file to a scanned folder to make this episode playable."}
                </p>
            </div>

            {/* Right rail */}
            <div className="shrink-0 flex items-center justify-end gap-3.5 sm:w-[196px]">
                {present ? (
                    <>
                        <span className="hidden sm:flex items-center gap-1 w-[42px] text-xs font-semibold tabular-nums text-base-content/85">
                            {rating ? (
                                <>
                                    <Star size={12} className="fill-warning text-warning" />
                                    {rating}
                                </>
                            ) : null}
                        </span>
                        <button type="button" className={`w-[84px] sm:w-[100px] h-[34px] rounded-md border text-[13px] font-semibold cursor-pointer transition-colors ${action.cls}`}>
                            {action.label}
                        </button>
                    </>
                ) : (
                    <span className="inline-flex items-center justify-center h-[34px] px-3 rounded-md border border-dashed border-base-content/25 text-xs font-semibold text-base-content/70 whitespace-nowrap">
                        Not in library
                    </span>
                )}
                <span
                    role="img"
                    aria-label={ringLabel}
                    title={ringLabel}
                    className={`hidden sm:flex w-5 h-5 rounded-full shrink-0 box-border items-center justify-center ${ringCls}`}
                    style={state === "progress" ? { background: `conic-gradient(var(--color-primary) ${pct}%, transparent 0)` } : undefined}>
                    {state === "watched" && <Check size={11} strokeWidth={3.6} className="text-primary-content" />}
                </span>
            </div>
        </div>
    );
}

// ─── Release countdown (details page) ────────────────────────────────────────
// Four equal tiles on their own row: fills the width on phones, stays compact on desktop.
function ReleaseCountdown({ t }) {
    const cells = [
        [t.d, "Days"],
        [t.h, "Hours"],
        [t.m, "Minutes"],
        [t.s, "Seconds"],
    ];
    return (
        <div className="mb-5 w-full max-w-sm sm:max-w-md" role="timer" aria-label={`Releases in ${t.d} days ${t.h} hours ${t.m} minutes`}>
            <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.18em] text-base-content/60">Releases in</p>
            <div className="grid grid-cols-4 gap-2 sm:gap-3">
                {cells.map(([v, label]) => (
                    <div key={label} className="rounded-xl border border-primary/40 bg-black/45 backdrop-blur-sm py-2.5 sm:py-3 text-center">
                        <div className={`text-2xl sm:text-3xl font-bold leading-none tabular-nums ${label === "Seconds" ? "text-primary" : "text-white"}`}>{String(v).padStart(2, "0")}</div>
                        <div className="mt-1.5 text-[9px] sm:text-[10px] font-semibold uppercase tracking-[0.12em] text-white/50">{label}</div>
                    </div>
                ))}
            </div>
        </div>
    );
}

// ─── Ratings section ──────────────────────────────────────────────────────────
function RatingsSection({ ratings }) {
    if (!ratings) return null;
    const { tmdb, tmdbVotes, imdb, imdbVotes, rottenTomatoes, metascore } = ratings;
    if (!tmdb && !imdb && !rottenTomatoes && !metascore) return null;
    return (
        <section className="w-full">
            <SectionHeading icon={BarChart2}>Ratings</SectionHeading>
            <div className="flex flex-wrap gap-3">
                {tmdb != null && (
                    <div className="flex items-center gap-3 bg-base-200 rounded-xl px-4 py-3 border border-white/5 min-w-7.5rem">
                        <div className="w-8 h-8 rounded-lg bg-[#01b4e4]/15 flex items-center justify-center shrink-0">
                            <Star size={15} className="text-[#01b4e4] fill-[#01b4e4]" />
                        </div>
                        <div>
                            <p className="text-[10px] text-base-content/72 font-semibold uppercase tracking-wider">TMDB</p>
                            <p className="text-lg font-bold text-white leading-none">
                                {tmdb}
                                <span className="text-xs text-base-content/66 font-normal">/10</span>
                            </p>
                            {tmdbVotes > 0 && <p className="text-[10px] text-base-content/66 mt-0.5">{fmtVotes(tmdbVotes)} votes</p>}
                        </div>
                    </div>
                )}
                {imdb != null && (
                    <div className="flex items-center gap-3 bg-base-200 rounded-xl px-4 py-3 border border-white/5 min-w-7.5rem">
                        <div className="w-8 h-8 rounded-lg bg-[#f5c518]/10 flex items-center justify-center shrink-0">
                            <span className="text-[9px] font-black text-[#f5c518] leading-none">IMDb</span>
                        </div>
                        <div>
                            <p className="text-[10px] text-base-content/72 font-semibold uppercase tracking-wider">IMDb</p>
                            <p className="text-lg font-bold text-white leading-none">
                                {imdb}
                                <span className="text-xs text-base-content/66 font-normal">/10</span>
                            </p>
                            {imdbVotes && <p className="text-[10px] text-base-content/66 mt-0.5">{fmtVotes(parseInt(imdbVotes, 10))} votes</p>}
                        </div>
                    </div>
                )}
                {rottenTomatoes && (
                    <div className="flex items-center gap-3 bg-base-200 rounded-xl px-4 py-3 border border-white/5 min-w-7.5rem">
                        <div className="w-8 h-8 rounded-lg bg-[#fa320a]/10 flex items-center justify-center shrink-0 text-base leading-none">🍅</div>
                        <div>
                            <p className="text-[10px] text-base-content/72 font-semibold uppercase tracking-wider">Tomatometer</p>
                            <p className="text-lg font-bold text-white leading-none">{rottenTomatoes}</p>
                        </div>
                    </div>
                )}
                {metascore != null && (
                    <div className="flex items-center gap-3 bg-base-200 rounded-xl px-4 py-3 border border-white/5 min-w-7.5rem">
                        <div
                            className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                            style={{ background: metascore >= 61 ? "rgba(54,135,22,0.18)" : metascore >= 40 ? "rgba(255,178,0,0.18)" : "rgba(220,38,38,0.18)" }}>
                            <span className="text-xs font-black" style={{ color: metascore >= 61 ? "#4ade80" : metascore >= 40 ? "#fbbf24" : "#f87171" }}>
                                {metascore}
                            </span>
                        </div>
                        <div>
                            <p className="text-[10px] text-base-content/72 font-semibold uppercase tracking-wider">Metascore</p>
                            <p className="text-lg font-bold text-white leading-none">
                                {metascore}
                                <span className="text-xs text-base-content/66 font-normal">/100</span>
                            </p>
                        </div>
                    </div>
                )}
            </div>
        </section>
    );
}

// ─── Episode Rating (series only) ─────────────────────────────────────────────
// Layout follows the reference image: summary cards, season × episode grid (fixed-size cells), legend and a
// selected-episode / season-snapshot column. Everything is read from the backend `seasons` object — nothing is fetched
// from OMDb here and no season average is calculated in React:
//   IMDb source:  seasons[n].rating · episodes[].rating · episodes[].imdbVotes   (OMDb)
//   TMDB source:  seasons[n].tmdbRating · episodes[].tmdbRating                  (original TMDB values, kept by the backend)
// `seasons[n].rating === undefined` means "OMDb data not loaded yet"; `null` means "loaded, nothing usable".
// Rating tiers live in ONE place (RATING_TIERS) — cell colours, legend, average bars and badges all read it.
const RATING_TIERS = [
    { min: 9.7, label: "Absolute Cinema", color: "#0a95f5", dot: "rgba(0,0,0,0.65)" },
    { min: 9.0, label: "Awesome", color: "#0f6b30", dot: "rgba(255,255,255,0.9)" },
    { min: 8.0, label: "Great", color: "#1db35a", dot: "rgba(255,255,255,0.9)" },
    { min: 7.0, label: "Good", color: "#e0a712", dot: "rgba(255,255,255,0.9)" },
    { min: 6.0, label: "Average", color: "#ee7d22", dot: "rgba(255,255,255,0.9)" },
    { min: 5.0, label: "Bad", color: "#e8474a", dot: "rgba(255,255,255,0.9)" },
    { min: -Infinity, label: "Garbage", color: "#7a1d2b", dot: "rgba(255,255,255,0.9)" },
];

function ratingTier(r) {
    return typeof r === "number" && Number.isFinite(r) ? RATING_TIERS.find((t) => r >= t.min) : null;
}

// "9.7+", "9.0 – 9.6", … "below 5.0" — derived from RATING_TIERS so it can never drift from the colours.
function tierRangeLabel(i) {
    const t = RATING_TIERS[i];
    if (t.min === -Infinity) return `below ${RATING_TIERS[i - 1].min.toFixed(1)}`;
    if (i === 0) return `${t.min.toFixed(1)}+`;
    return `${t.min.toFixed(1)} – ${(RATING_TIERS[i - 1].min - 0.1).toFixed(1)}`;
}

const SEASONS_PER_LINE = 12; // season columns per line of the rating grid (more seasons wrap into a new block)
const MONO_LABEL = "font-mono text-[10px] uppercase tracking-[0.14em] text-base-content/55";
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

// Source accessors — the only place that knows which backend field belongs to which source.
const epRating = (ep, source) => (source === "imdb" ? ep.rating : ep.tmdbRating !== undefined ? ep.tmdbRating : ep.rating);
const seasonAvg = (season, source) => (source === "imdb" ? season.rating : season.tmdbRating);
const seasonLoaded = (season, source) => (source === "imdb" ? season.rating !== undefined : true);

// Section heading — same look for "Episode Rating" and "Rate this episode"
function ErHeading({ title, meta }) {
    return (
        <div className="flex items-center gap-2 min-w-0">
            <span className="w-1 h-5 rounded-full bg-primary shrink-0" />
            <BarChart2 size={16} className="text-primary shrink-0" />
            <h2 className="text-base sm:text-lg font-bold text-base-content shrink-0">{title}</h2>
            {meta ? <span className="hidden sm:inline font-mono text-[11px] text-base-content/55 truncate">{meta}</span> : null}
        </div>
    );
}

function ErStat({ label, value, sub }) {
    return (
        <div className="bg-base-100 rounded-xl border border-white/5 px-3.5 py-2.5 min-w-0">
            <p className={MONO_LABEL}>{label}</p>
            <p className="mt-0.5 text-lg sm:text-xl font-bold text-base-content leading-tight tabular-nums truncate">{value}</p>
            <p className="text-[11px] text-base-content/60 truncate">{sub}</p>
        </div>
    );
}

function EpisodeRatingSection({ seasons, polling, seriesTitle, tmdbId, ratings, historyById, lastWatchedId, onPlayEpisode, onToggleWatched }) {
    const [source, setSource] = useState("imdb"); // "imdb" (default) | "tmdb"
    const [sel, setSel] = useState(null); // manual pick: { s: seasonNumber, e: episodeNumber } — null = follow history
    const [showWatched, setShowWatched] = useState(true);
    const [busy, setBusy] = useState(false);

    // History drives the selection: whenever the last-watched episode changes (watched something new, or the entry was
    // removed from history) a manual pick is dropped and the selection follows it again.
    useEffect(() => {
        setSel(null);
    }, [lastWatchedId]);

    const entries = useMemo(() => Object.entries(seasons || {}).sort(([a], [b]) => Number(a) - Number(b)), [seasons]);

    // columns = seasons, rows = episode numbers (first file wins when a number is duplicated)
    const model = useMemo(() => {
        let rowCount = 0;
        let totalEps = 0;
        const rated = []; // every valid rating of the active source: { s, e, r }
        let firstYear = null;
        let lastYear = null;
        const cols = entries.map(([num, season]) => {
            const byEp = new Map();
            for (const ep of season.episodes || []) {
                if (Number.isInteger(ep.episode) && ep.episode > 0 && !byEp.has(ep.episode)) byEp.set(ep.episode, ep);
            }
            for (const [n, ep] of byEp) {
                if (n > rowCount) rowCount = n;
                totalEps++;
                const r = epRating(ep, source);
                if (isNum(r)) rated.push({ s: num, e: n, r });
                const y = ep.airDate ? new Date(ep.airDate).getFullYear() : NaN;
                if (Number.isFinite(y)) {
                    firstYear = firstYear == null ? y : Math.min(firstYear, y);
                    lastYear = lastYear == null ? y : Math.max(lastYear, y);
                }
            }
            return { num, season, byEp, loaded: seasonLoaded(season, source), avg: seasonAvg(season, source) };
        });
        const avgCols = cols.filter((c) => isNum(c.avg));
        const bestSeason = avgCols.reduce((m, c) => (!m || c.avg > m.avg ? c : m), null);
        const weakSeason = avgCols.reduce((m, c) => (!m || c.avg < m.avg ? c : m), null);
        const maxR = rated.reduce((m, x) => Math.max(m, x.r), -Infinity);
        const minR = rated.reduce((m, x) => Math.min(m, x.r), Infinity);
        const top = rated.find((x) => x.r === maxR) || null;
        const low = rated.find((x) => x.r === minR) || null;
        return { cols, rowCount, totalEps, rated, bestSeason, weakSeason, top, low, topTies: rated.filter((x) => x.r === maxR).length, firstYear, lastYear };
    }, [entries, source]);

    const { cols, rowCount, rated, bestSeason, weakSeason, top, low } = model;
    const anyLoaded = cols.some((c) => c.loaded);
    if (!cols.length || rowCount === 0) return null;

    const srcLabel = source === "imdb" ? "IMDb" : "TMDB";

    const heading = <ErHeading title="Episode Rating" meta={`${seriesTitle ? `${seriesTitle} · ` : ""}${cols.length} season${cols.length === 1 ? "" : "s"} · ${model.totalEps} episodes`} />;

    if (!anyLoaded && !polling) {
        return (
            <section className="w-full">
                <div className="bg-base-200 rounded-2xl border border-white/5 p-3 sm:p-4">
                    {heading}
                    <p className="mt-4 text-sm text-base-content/70">Episode ratings are not available yet. Check that OMDB_API_KEY is set and look for "[OMDb]" lines in the server log.</p>
                    <button type="button" onClick={() => setSource("tmdb")} className="mt-3 text-xs text-primary cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary/70">
                        Show TMDB ratings instead
                    </button>
                </div>
            </section>
        );
    }

    // ── selection: manual pick → else the last watched episode of this series → else the first episode ──
    let fromHistory = null;
    if (lastWatchedId) {
        for (const c of cols) for (const [n, ep] of c.byEp) if (ep.id === lastWatchedId) fromHistory = { s: c.num, e: n };
    }
    const firstCol = cols.find((c) => c.byEp.size > 0);
    const first = firstCol ? { s: firstCol.num, e: Math.min(...firstCol.byEp.keys()) } : null;
    const cur = sel || fromHistory || first;
    const curCol = cols.find((c) => c.num === cur?.s) || null;
    const curEp = curCol?.byEp.get(cur?.e) || null;
    const curRating = curEp ? epRating(curEp, source) : null;
    const curTier = ratingTier(curRating);
    const curEntry = curEp?.id ? historyById?.get(curEp.id) : null;
    const curState = curEp?.id ? epState(curEp, curEntry) : "missing";
    const isWatched = curState === "watched";

    // snapshot of the selected season (the average comes from the backend; only highest / lowest / spread are derived)
    const sRated = curCol ? [...curCol.byEp.entries()].filter(([, ep]) => isNum(epRating(ep, source))).map(([n, ep]) => ({ n, r: epRating(ep, source) })) : [];
    const sHigh = sRated.reduce((m, x) => (!m || x.r > m.r ? x : m), null);
    const sLow = sRated.reduce((m, x) => (!m || x.r < m.r ? x : m), null);
    const diff = isNum(curRating) && isNum(curCol?.avg) ? curRating - curCol.avg : null;
    const rank = isNum(curRating) ? 1 + rated.filter((x) => x.r > curRating).length : null;

    const seriesRating = source === "imdb" ? ratings?.imdb : ratings?.tmdb;
    const seriesVotes = parseInt(source === "imdb" ? ratings?.imdbVotes : ratings?.tmdbVotes, 10) || null;
    const years = model.firstYear ? (model.lastYear && model.lastYear !== model.firstYear ? `${model.firstYear} – ${model.lastYear}` : `${model.firstYear}`) : null;

    // A short grid (few episodes per season) would leave a tall empty gap beside the side column → stack the cards below it instead.
    const seasonLines = Array.from({ length: Math.ceil(cols.length / SEASONS_PER_LINE) }, (_, i) => cols.slice(i * SEASONS_PER_LINE, (i + 1) * SEASONS_PER_LINE));
    const compact = rowCount <= 5 && seasonLines.length === 1;

    const toggleWatched = async () => {
        if (!curEp?.id || busy || !onToggleWatched) return;
        setBusy(true);
        try {
            await onToggleWatched(curEp, isWatched);
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="w-full min-w-0 flex flex-col gap-6 sm:gap-8">
        {/* ═══ Section 1 — Episode Rating ═══ */}
        <section className="w-full min-w-0">
            <div className="bg-base-200 rounded-2xl border border-white/5 p-3 sm:p-4">
                {/* header — wraps on narrow screens: title on its own line, controls below */}
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5">
                    {heading}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                        <button type="button" role="switch" aria-checked={showWatched} onClick={() => setShowWatched((v) => !v)} className="flex items-center gap-2 text-xs text-base-content/80 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary/70">
                            <span className={`relative w-9 h-5 rounded-full transition-colors ${showWatched ? "bg-primary" : "bg-base-300"}`}>
                                <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${showWatched ? "translate-x-4" : ""}`} />
                            </span>
                            Watched marks
                        </button>
                        <div role="group" aria-label="Rating source" className="flex rounded-lg border border-white/10 bg-base-100 p-0.5">
                            {[
                                ["imdb", "IMDb"],
                                ["tmdb", "TMDB"],
                            ].map(([key, label]) => (
                                <button
                                    key={key}
                                    type="button"
                                    aria-pressed={source === key}
                                    onClick={() => setSource(key)}
                                    className={`px-3.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary/70 ${source === key ? "bg-primary text-primary-content" : "text-base-content/70 hover:text-base-content"}`}>
                                    {label}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                {/* summary cards */}
                <div className="mt-3 grid grid-cols-2 md:grid-cols-4 gap-2 sm:gap-3">
                    <ErStat
                        label={`${srcLabel} rating`}
                        value={isNum(seriesRating) ? (
                            <>
                                {seriesRating.toFixed(1)}
                                <span className="text-base text-base-content/60 font-semibold"> / 10</span>
                            </>
                        ) : (
                            "–"
                        )}
                        sub={[seriesVotes ? `${fmtVotes(seriesVotes)} votes` : null, years].filter(Boolean).join(" · ") || srcLabel}
                    />
                    <ErStat label="Best season" value={bestSeason ? `S${bestSeason.num} · ${bestSeason.avg.toFixed(1)}` : "–"} sub="Season average" />
                    <ErStat label="Weakest season" value={weakSeason ? `S${weakSeason.num} · ${weakSeason.avg.toFixed(1)}` : "–"} sub="Season average" />
                    <ErStat
                        label="Episode range"
                        value={top && low ? `${low.r.toFixed(1)} – ${top.r.toFixed(1)}` : "–"}
                        sub={top && low ? `Low S${low.s}E${low.e} · ${model.topTies} tied at top` : "No episode ratings"}
                    />
                </div>

                <div className={`mt-3 grid gap-3 items-start ${compact ? "" : "lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-stretch"}`}>
                    {/* ── grid — on desktop the box is as tall as the side column; the legend sits at its bottom edge ── */}
                    <div className="bg-base-100 rounded-xl border border-white/5 px-4 py-3 min-w-0 flex flex-col">
                        {/* seasons are laid out at most SEASONS_PER_LINE per line; more seasons continue in the next block below */}
                        <div className="flex flex-col gap-4 mb-3">
                            {seasonLines.map((line, li) => {
                                const lineRows = Array.from({ length: Math.max(0, ...line.map((c) => (c.byEp.size ? Math.max(...c.byEp.keys()) : 0))) }, (_, i) => i + 1);
                                return (
                                    <div key={li} className={`overflow-x-auto overscroll-x-contain ${lineRows.length > 24 ? "overflow-y-auto max-h-[70vh]" : ""}`} role="region" aria-label={`Episode ratings, seasons ${line[0].num}–${line[line.length - 1].num}`}>
                                        <div className="grid gap-1.5 w-max [--cw:3rem] sm:[--cw:4.25rem]" style={{ gridTemplateColumns: `2rem repeat(${line.length}, var(--cw))`, marginLeft: 0, marginRight: "auto" }}>
                                            <div className="sticky top-0 left-0 z-30 bg-base-100" />
                                            {line.map((c) => (
                                                <div key={`h${c.num}`} className={`sticky top-0 z-20 bg-base-100 pb-1 text-center font-mono text-[11px] font-semibold ${cur?.s === c.num ? "text-primary" : "text-base-content/70"}`}>
                                                    S{c.num}
                                                </div>
                                            ))}

                                            {lineRows.map((n) => (
                                                <EpisodeRatingRow key={n} n={n} cols={line} cur={cur} source={source} polling={polling} showWatched={showWatched} historyById={historyById} onSelect={setSel} />
                                            ))}

                                            <div className="sticky bottom-0 left-0 z-30 bg-base-100 flex items-center pt-2 font-mono text-[10px] font-semibold text-base-content/70">AVG</div>
                                            {line.map((c) => {
                                                const tier = ratingTier(c.avg);
                                                return (
                                                    <div key={`a${c.num}`} className="sticky bottom-0 z-20 bg-base-100 pt-2 text-center" title={tier ? `Season ${c.num} average · ${tier.label}` : `Season ${c.num} average unavailable`}>
                                                        <div className="text-sm font-bold tabular-nums text-base-content leading-none">{isNum(c.avg) ? c.avg.toFixed(1) : <span className="text-base-content/35">–</span>}</div>
                                                        <div className="mx-auto mt-1.5 h-[3px] w-12 rounded-full" style={{ background: tier ? tier.color : "transparent" }} />
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>

                        <div className="mt-auto pt-3 border-t border-white/5 grid grid-cols-2 sm:flex sm:flex-wrap gap-x-4 sm:gap-x-5 gap-y-1.5">
                            {RATING_TIERS.map((t, i) => (
                                <div key={t.label} className="flex items-center gap-1.5 text-xs text-base-content/80 min-w-0">
                                    <span className="w-2.5 h-2.5 rounded-[3px] shrink-0" style={{ background: t.color }} />
                                    <span>{t.label}</span>
                                    <span className="font-mono text-[11px] text-base-content/50 tabular-nums">{tierRangeLabel(i)}</span>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* ── selected episode + season snapshot ── */}
                    <div className={`grid gap-3 items-start content-start min-w-0 md:grid-cols-2 ${compact ? "" : "lg:grid-cols-1"}`}>
                        <div className="bg-base-100 rounded-xl border border-white/5 p-3.5">
                            <div className="flex items-center justify-between gap-2">
                                <p className={MONO_LABEL}>Selected episode</p>
                                {isWatched && <span className="px-2 py-0.5 rounded-full bg-success/20 text-success text-[11px] font-semibold">Watched</span>}
                                {curState === "progress" && <span className="px-2 py-0.5 rounded-full bg-warning/20 text-warning text-[11px] font-semibold">In progress</span>}
                            </div>

                            <div className={`relative mt-3 aspect-video rounded-lg overflow-hidden bg-base-300 ${compact ? "max-h-44" : ""}`}>
                                {curEp?.still ? <img src={curEp.still} alt="" className="w-full h-full object-cover" loading="lazy" /> : <Film size={42} className="absolute inset-0 m-auto text-base-content/20" />}
                                {isNum(curRating) && curTier && (
                                    <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-bold text-white" style={{ background: curTier.color }}>
                                        <Star size={11} className="fill-white" /> {curRating.toFixed(1)}
                                    </span>
                                )}
                                <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/75 text-white font-mono text-[10px]">Preview</span>
                            </div>

                            <p className="mt-3 font-mono text-xs text-primary">
                                S{cur?.s} · E{cur?.e}
                            </p>
                            <p className="mt-0.5 text-[15px] font-bold text-base-content leading-snug">{curEp?.title || curEp?.name || `Episode ${cur?.e}`}</p>
                            <p className="text-xs text-base-content/60">{curTier ? `${curTier.label} on ${srcLabel}` : `No ${srcLabel} rating`}</p>

                            <div className="mt-3 grid grid-cols-2 gap-2">
                                <div className="rounded-lg bg-base-200 px-3 py-2">
                                    <p className="text-[11px] text-base-content/60">vs season avg</p>
                                    <p className={`text-sm font-bold tabular-nums ${diff == null ? "text-base-content/40" : diff >= 0 ? "text-success" : "text-error"}`}>{diff == null ? "–" : `${diff >= 0 ? "+" : ""}${diff.toFixed(1)}`}</p>
                                </div>
                                <div className="rounded-lg bg-base-200 px-3 py-2">
                                    <p className="text-[11px] text-base-content/60">Series rank</p>
                                    <p className="text-sm font-bold tabular-nums text-base-content">{rank == null ? "–" : `#${rank} of ${rated.length}`}</p>
                                </div>
                            </div>
                            {source === "imdb" && curEp?.imdbVotes ? <p className="mt-2 text-[11px] text-base-content/50">{Number(curEp.imdbVotes).toLocaleString()} IMDb votes</p> : null}

                            <div className="mt-3 flex items-center gap-2">
                                <button
                                    type="button"
                                    disabled={!curEp?.id}
                                    onClick={() => curEp?.id && onPlayEpisode?.(curEp.id)}
                                    className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-primary text-primary-content text-[13px] font-semibold h-9 hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary/70">
                                    <Play size={15} className="fill-current" /> Play S{cur?.s} · E{cur?.e}
                                </button>
                                <button
                                    type="button"
                                    disabled={!curEp?.id || busy}
                                    aria-pressed={isWatched}
                                    aria-label={isWatched ? "Mark as unwatched" : "Mark as watched"}
                                    title={isWatched ? "Watched — click to remove from history" : "Mark as watched"}
                                    onClick={toggleWatched}
                                    className={`shrink-0 w-10 h-9 inline-flex items-center justify-center rounded-lg border transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary/70 ${isWatched ? "bg-success/20 border-success/40 text-success" : "bg-base-200 border-white/10 text-base-content/80 hover:text-base-content"}`}>
                                    {busy ? <span className="loading loading-spinner loading-xs" /> : <Check size={17} strokeWidth={2.5} />}
                                </button>
                            </div>
                        </div>

                        <div className="bg-base-100 rounded-xl border border-white/5 p-3.5">
                            <p className={MONO_LABEL}>Season {cur?.s} snapshot</p>
                            <dl className="mt-1.5 text-[13px] divide-y divide-white/5">
                                {[
                                    ["Average", isNum(curCol?.avg) ? curCol.avg.toFixed(1) : "–"],
                                    ["Highest", sHigh ? `${sHigh.r.toFixed(1)} · E${sHigh.n}` : "–"],
                                    ["Lowest", sLow ? `${sLow.r.toFixed(1)} · E${sLow.n}` : "–"],
                                    ["Spread", sHigh && sLow ? (sHigh.r - sLow.r).toFixed(1) : "–"],
                                ].map(([k, v]) => (
                                    <div key={k} className="flex items-center justify-between py-1.5">
                                        <dt className="text-base-content/60">{k}</dt>
                                        <dd className="font-bold tabular-nums text-base-content">{v}</dd>
                                    </div>
                                ))}
                            </dl>
                        </div>
                    </div>
                </div>
            </div>
        </section>

        {/* ═══ Section 2 — Rate this episode + FLUX rating (its own section; follows the episode selected above) ═══ */}
        {tmdbId && curEp && cur && (
            <section className="w-full min-w-0">
                <div className="bg-base-200 rounded-2xl border border-white/5 p-3 sm:p-4">
                    <ErHeading title="Rate this episode" meta={`S${cur.s} · E${cur.e}${curEp.title ? ` · ${curEp.title}` : ""}`} />
                    <EpisodeRatePanels key={`${cur.s}-${cur.e}`} tmdbId={tmdbId} season={cur.s} episode={cur.e} imdbValue={curEp.rating} />
                </div>
            </section>
        )}
        </div>
    );
}

function EpisodeRatingRow({ n, cols, cur, source, polling, showWatched, historyById, onSelect }) {
    return (
        <>
            <div className={`sticky left-0 z-10 bg-base-100 flex items-center font-mono text-[10px] font-semibold pr-1 ${cur?.e === n ? "text-primary" : "text-base-content/70"}`}>E{n}</div>
            {cols.map((c) => {
                const ep = c.byEp.get(n);
                if (!ep) return <div key={c.num} />; // this season has fewer episodes → blank, like the reference
                if (!c.loaded) {
                    return polling ? (
                        <div key={c.num} className="h-10 sm:h-9 rounded-lg bg-base-300/50 animate-pulse" />
                    ) : (
                        <div key={c.num} className="h-10 sm:h-9 rounded-lg bg-base-300/40 border border-white/5 flex items-center justify-center text-sm text-base-content/35">
                            –
                        </div>
                    );
                }
                const r = epRating(ep, source);
                const tier = ratingTier(r);
                const isSel = cur?.s === c.num && cur?.e === n;
                const watched = showWatched && ep.id && historyById?.get(ep.id)?.completed;
                const label = `S${c.num} · E${n}${ep.title ? ` — ${ep.title}` : ""}`;
                const src = source === "imdb" ? "IMDb" : "TMDB";
                const votes = source === "imdb" && ep.imdbVotes ? ` · ${Number(ep.imdbVotes).toLocaleString()} votes` : "";
                return (
                    <button
                        key={c.num}
                        type="button"
                        onClick={() => onSelect({ s: c.num, e: n })}
                        title={tier ? `${label}\n${src} ${r.toFixed(1)}${votes} · ${tier.label}` : `${label}\nNo ${src} rating`}
                        className={`relative h-10 sm:h-9 rounded-lg flex items-center justify-center text-sm font-bold tabular-nums cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary/70 transition-transform hover:scale-[1.04] ${tier ? "text-white" : "bg-base-300/40 border border-white/5 text-base-content/35"} ${isSel ? "ring-2 ring-white" : ""}`}
                        style={tier ? { background: tier.color } : undefined}>
                        {tier ? r.toFixed(1) : "–"}
                        {watched && <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full" style={{ background: tier ? tier.dot : "rgba(255,255,255,0.7)" }} />}
                    </button>
                );
            })}
        </>
    );
}

const EPISODE_TAGS = ["Writing", "Acting", "Pacing", "Visuals", "Score", "Ending"]; // same list the server accepts

function RatingBadge({ value }) {
    const tier = ratingTier(value);
    return (
        <span className={`inline-flex items-center justify-center rounded-md px-2 py-0.5 text-sm font-bold tabular-nums ${tier ? "text-white" : "text-base-content/40 bg-base-300"}`} style={tier ? { background: tier.color } : undefined}>
            {isNum(value) ? value.toFixed(1) : "–"}
        </span>
    );
}

// Rate this episode + FLUX rating. Server: /api/reviews/episode/:tmdbId/:season/:episode (reviewController.js).
// The FLUX rating is the mean of every account's rating of this episode; "mine" is the signed-in account's own.
function EpisodeRatePanels({ tmdbId, season, episode, imdbValue }) {
    const { user } = useAuth();
    const { data } = useEpisodeRating(tmdbId, season, episode);
    const { save, clear } = useEpisodeRatingMutations(tmdbId, season, episode);

    const mine = data?.mine ?? null;
    const [rating, setRating] = useState(0);
    const [tags, setTags] = useState([]);
    const [note, setNote] = useState("");
    const [msg, setMsg] = useState(null); // { ok: boolean, text }

    // what the server holds for this account → the form (also after saving / clearing / switching account)
    useEffect(() => {
        setRating(mine?.rating ?? 0);
        setTags(mine?.tags ?? []);
        setNote(mine?.content ?? "");
    }, [mine?.updatedAt, mine?.rating, user?.id]);

    const sameTags = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
    const dirty = rating !== (mine?.rating ?? 0) || !sameTags(tags, mine?.tags ?? []) || note.trim() !== (mine?.content ?? "");
    const tier = ratingTier(rating);
    const busy = save.isPending || clear.isPending;

    const onSave = async () => {
        if (!user) return setMsg({ ok: false, text: "Sign in to rate episodes." });
        if (!rating) return setMsg({ ok: false, text: "Pick a rating from 1 to 10." });
        try {
            await save.mutateAsync({ rating, tags, content: note });
            setMsg({ ok: true, text: "Saved to your profile" });
        } catch (err) {
            setMsg({ ok: false, text: err?.message || "Could not save your rating." });
        }
    };
    const onClear = async () => {
        if (!mine) return;
        try {
            await clear.mutateAsync();
            setMsg(null);
        } catch (err) {
            setMsg({ ok: false, text: err?.message || "Could not clear your rating." });
        }
    };

    // ── FLUX rating card values ──
    const count = data?.count ?? 0;
    const avg = data?.average ?? null;
    const avgTier = ratingTier(avg);
    const hist = data?.histogram ?? Array(10).fill(0);
    const maxBar = Math.max(1, ...hist);
    const delta = mine && isNum(avg) ? mine.rating - avg : null;

    return (
        <div className="mt-3 grid gap-3 items-start min-w-0 lg:grid-cols-[minmax(0,1fr)_18rem]">
            {/* ── rate this episode ── */}
            <div className="bg-base-100 rounded-xl border border-white/5 p-3.5 sm:p-4 min-w-0">
                <div className="flex items-center justify-between gap-3">
                    <p className={MONO_LABEL}>
                        Your rating · S{season} · E{episode}
                    </p>
                    <button type="button" disabled={!mine || busy} onClick={onClear} className="px-2.5 py-1 rounded-lg bg-base-200 text-xs font-semibold text-base-content/80 hover:text-base-content disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary/70">
                        Clear rating
                    </button>
                </div>

                <p className="mt-3 flex flex-wrap items-baseline gap-x-3 text-base sm:text-lg font-bold text-base-content">
                    {rating ? `${rating} / 10 · ${tier.label}` : "Pick a rating"}
                    {mine && !dirty && <span className="text-xs font-normal text-base-content/60">Saved to your profile</span>}
                </p>

                <div className="mt-3 grid grid-cols-5 sm:grid-cols-10 gap-1.5 sm:gap-2" role="radiogroup" aria-label="Your rating">
                    {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => {
                        const on = rating === n;
                        return (
                            <button
                                key={n}
                                type="button"
                                role="radio"
                                aria-checked={on}
                                onClick={() => {
                                    setRating(n);
                                    setMsg(null);
                                }}
                                className={`h-11 sm:h-10 rounded-lg border text-sm font-semibold transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary/70 ${on ? "border-transparent text-white" : "bg-base-200 border-white/10 text-base-content/85 hover:border-white/25"}`}
                                style={on ? { background: ratingTier(n).color } : undefined}>
                                {n}
                            </button>
                        );
                    })}
                </div>
                <div className="mt-2 flex justify-between text-[11px] text-base-content/60">
                    <span>1 · {ratingTier(1).label}</span>
                    <span>10 · {ratingTier(10).label}</span>
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                    {EPISODE_TAGS.map((tag) => {
                        const on = tags.includes(tag);
                        return (
                            <button
                                key={tag}
                                type="button"
                                aria-pressed={on}
                                onClick={() => setTags((cur) => (cur.includes(tag) ? cur.filter((x) => x !== tag) : [...cur, tag]))}
                                className={`px-3 py-1.5 sm:py-1 rounded-full border text-xs font-semibold transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary/70 ${on ? "bg-primary border-primary text-primary-content" : "bg-base-200 border-white/10 text-base-content/80 hover:border-white/25"}`}>
                                {tag}
                            </button>
                        );
                    })}
                </div>

                <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={2000}
                    rows={2}
                    placeholder="Write a review…"
                    className="mt-3 w-full resize-y rounded-lg bg-base-200 border border-white/10 px-3 py-2.5 text-sm text-base-content placeholder:text-base-content/45 outline-none focus:border-white/30"
                />

                <div className="mt-3 flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                    <p className={`text-sm ${msg && !msg.ok ? "text-error" : "text-base-content/65"}`}>{msg ? msg.text : user ? "Your number counts toward the FLUX score." : "Sign in to rate episodes — your number counts toward the FLUX score."}</p>
                    <button
                        type="button"
                        disabled={busy || !rating || (!dirty && Boolean(mine))}
                        onClick={onSave}
                        className="px-4 h-10 sm:h-9 w-full sm:w-auto rounded-lg bg-primary text-primary-content text-[13px] font-semibold hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary/70">
                        {save.isPending ? "Saving…" : "Save rating"}
                    </button>
                </div>
            </div>

            {/* ── FLUX rating ── */}
            <div className="bg-base-100 rounded-xl border border-white/5 p-3.5 min-w-0">
                <div className="flex items-center justify-between gap-2">
                    <p className={MONO_LABEL}>FLUX rating</p>
                    <span className="text-xs text-base-content/60">
                        {count} rating{count === 1 ? "" : "s"}
                    </span>
                </div>

                <div className="mt-3 flex items-center gap-3">
                    <div className={`w-14 h-14 shrink-0 rounded-xl flex items-center justify-center text-xl font-bold tabular-nums ${avgTier ? "text-white" : "bg-base-300 text-base-content/40"}`} style={avgTier ? { background: avgTier.color } : undefined}>
                        {isNum(avg) ? avg.toFixed(1) : "–"}
                    </div>
                    <div className="min-w-0">
                        <p className="font-bold text-base-content leading-tight">{avgTier ? avgTier.label : "No ratings yet"}</p>
                        <p className="text-xs text-base-content/60 leading-snug">Average of profiles on this server</p>
                    </div>
                </div>

                <div className="mt-4 flex items-end gap-1.5 h-14" aria-label="Rating distribution">
                    {hist.map((c, i) => (
                        <div key={i} className="flex-1 h-full flex items-end">
                            <div className={`w-full rounded-sm ${mine?.rating === i + 1 ? "bg-primary" : "bg-base-content/25"}`} style={{ height: `${c ? Math.max(8, (c / maxBar) * 100) : 3}%` }} title={`${i + 1}: ${c} rating${c === 1 ? "" : "s"}`} />
                        </div>
                    ))}
                </div>
                <div className="mt-1 flex gap-1.5">
                    {hist.map((_, i) => (
                        <span key={i} className="flex-1 text-center text-[10px] text-base-content/55 tabular-nums">
                            {i + 1}
                        </span>
                    ))}
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2">
                    {[
                        ["IMDb", imdbValue],
                        ["FLUX", avg],
                        ["You", mine?.rating ?? null],
                    ].map(([label, v]) => (
                        <div key={label} className="rounded-lg bg-base-200 px-2.5 py-2">
                            <p className="text-[11px] text-base-content/60">{label}</p>
                            <div className="mt-1">
                                <RatingBadge value={v} />
                            </div>
                        </div>
                    ))}
                </div>

                <p className="mt-3 text-xs text-base-content/65">
                    {delta == null
                        ? count === 0
                            ? "No ratings yet — be the first to rate this episode."
                            : "Rate this episode to compare it with the FLUX average."
                        : Math.abs(delta) < 0.05
                          ? "You rated exactly the FLUX average."
                          : `You rated ${Math.abs(delta).toFixed(1)} ${delta > 0 ? "above" : "below"} the FLUX average.`}
                </p>
            </div>
        </div>
    );
}

// ─── Production companies section ─────────────────────────────────────────────
// Quiet logo gallery — clean landscape card, logo plate + name + country.
// No modal, no click behavior — just a plain informational display.
function ProductionCompanyCard({ c }) {
    const flag = flagEmoji(c.originCountry);

    return (
        <div className="flex items-start gap-3 bg-base-200 rounded-xl border border-white/5 px-3.5 py-3 w-40 sm:w-44 shrink-0">
            <div className="w-12 h-9 rounded-md bg-white/95 ring-1 ring-black/5 flex items-center justify-center shrink-0 p-1 mt-0.5">
                {c.logo ? <img src={c.logo} alt={c.name} className="w-full h-full object-contain" loading="lazy" /> : <Clapperboard size={16} className="text-base-content/35" />}
            </div>
            <div className="min-w-0 flex-1">
                <p className="text-[12px] font-semibold text-base-content/90 leading-snug line-clamp-2">{c.name}</p>
                {(flag || c.originCountry) && (
                    <p className="text-[10px] text-base-content/50 mt-1">
                        {flag ? `${flag} ` : ""}
                        {c.originCountry}
                    </p>
                )}
            </div>
        </div>
    );
}

// Responsive: below the `sm` breakpoint (phones) this is a horizontal-scroll
// row with the scrollbar hidden (this app's global index.css already hides
// scrollbars everywhere, plus the inline style below as a safety net); from
// `sm:` up it switches to a normal wrapping grid instead of scrolling.
function ProductionCompaniesSection({ companies }) {
    if (!companies?.length) return null;
    return (
        <section className="w-full">
            <SectionHeading icon={Clapperboard}>Production</SectionHeading>
            <div className="flex gap-3 overflow-x-auto pb-2 -mx-1 px-1 sm:flex-wrap sm:overflow-x-visible sm:mx-0 sm:px-0 sm:pb-0" style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}>
                {companies.map((c) => (
                    <ProductionCompanyCard key={c.tmdbCompanyId} c={c} />
                ))}
            </div>
        </section>
    );
}

// ─── Reviews section ──────────────────────────────────────────────────────────
// Fetches each review by ID from TMDB and shows full cards like Plex/reference UI
const Profile_IMG = "https://image.tmdb.org/t/p/w45";

function StarRating({ rating, max = 10 }) {
    // TMDB ratings are /10, display as /5 stars
    const stars = rating != null ? Math.round((rating / max) * 5) : null;
    if (stars == null) return null;
    return (
        <div className="flex items-center gap-0.5">
            {Array.from({ length: 5 }).map((_, i) => (
                <Star key={i} size={13} className={i < stars ? "text-warning fill-warning" : "text-base-content/58 fill-base-content/45"} />
            ))}
        </div>
    );
}

// ─── Trailers & Extras ────────────────────────────────────────────────────────
function TrailersSection({ videos, onPlay }) {
    const scrollRef = useRef(null);
    if (!videos?.length) return null;
    const scroll = (dir) => scrollRef.current?.scrollBy({ left: dir * 360, behavior: "smooth" });
    return (
        <section className="w-full">
            <div className="flex items-center justify-between mb-3">
                <h2 className="text-base sm:text-lg font-semibold text-base-content flex items-center gap-2">
                    <PlayCircle size={18} className="text-primary" /> Trailers &amp; Extras
                </h2>
                <div className="flex gap-1">
                    <button onClick={() => scroll(-1)} className="w-7 h-7 rounded-full bg-base-300 hover:bg-base-200 flex items-center justify-center transition-colors" aria-label="Scroll left">
                        <ChevronLeft size={14} className="text-base-content/84" />
                    </button>
                    <button onClick={() => scroll(1)} className="w-7 h-7 rounded-full bg-base-300 hover:bg-base-200 flex items-center justify-center transition-colors" aria-label="Scroll right">
                        <ChevronRight size={14} className="text-base-content/84" />
                    </button>
                </div>
            </div>
            <div ref={scrollRef} className="flex gap-3 overflow-x-auto pb-2" style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}>
                {videos.map((v) => (
                    <button
                        key={v.key}
                        onClick={() => onPlay(v.key)}
                        className="shrink-0 w-52 sm:w-60 group relative rounded-xl overflow-hidden bg-base-300 border border-white/5 hover:border-primary/30 transition-all hover:scale-[1.02] text-left">
                        <div className="relative aspect-video">
                            <img src={`https://img.youtube.com/vi/${v.key}/mqdefault.jpg`} alt={v.name} className="w-full h-full object-cover" loading="lazy" />
                            <div className="absolute inset-0 bg-black/35 group-hover:bg-black/15 transition-colors flex items-center justify-center">
                                <div className="w-10 h-10 rounded-full bg-black/40 group-hover:bg-primary/80 backdrop-blur-sm flex items-center justify-center transition-all group-hover:scale-110">
                                    <Play size={16} fill="white" className="text-white ml-0.5" />
                                </div>
                            </div>
                            <span className="absolute top-2 left-2 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-black/60 text-white/92">{v.type}</span>
                        </div>
                        <div className="px-3 py-2">
                            <p className="text-xs font-medium text-base-content line-clamp-2 leading-tight">{v.name}</p>
                        </div>
                    </button>
                ))}
            </div>
        </section>
    );
}

// ─── Detail cell ──────────────────────────────────────────────────────────────
function DetailCell({ label, value, icon: Icon, iconClass = "text-base-content/72", note }) {
    if (value == null || value === "") return null;
    return (
        <div className="bg-base-200 rounded-xl p-3 flex flex-col gap-1 border border-white/5 transition-all duration-200 hover:border-primary/20 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-black/20">
            <div className="flex items-center gap-1.5 text-xs text-base-content/76">
                {Icon && <Icon size={11} className={iconClass} />}
                {label}
            </div>
            <p className="text-sm font-semibold text-base-content leading-snug">{value}</p>
            {note && <span className="text-[10px] font-bold text-primary/80 leading-none mt-0.5">{note}</span>}
        </div>
    );
}

// ─── Episodes panel (single season) ──────────────────────────────────────────
function EpisodesAccordion({ season, onPlay, historyById, lastWatchedId }) {
    const [showAll, setShowAll] = useState(false);
    const eps = season.episodes || [];
    const visibleEps = showAll ? eps : eps.slice(0, 5);

    return (
        <div className="bg-base-200 rounded-xl overflow-hidden border border-white/5">
            {visibleEps.map((ep, i) => (
                <EpisodeItem
                    key={ep.id || ep.episode}
                    ep={ep}
                    entry={ep.id ? historyById.get(ep.id) : undefined}
                    isFirst={i === 0}
                    isLastWatched={Boolean(ep.id) && ep.id === lastWatchedId}
                    onPlay={onPlay}
                />
            ))}
            {eps.length > 5 && (
                <button
                    type="button"
                    className="w-full h-11 flex items-center justify-center gap-1.5 border-t border-white/5 text-xs font-semibold text-primary hover:bg-base-300/50 transition-colors cursor-pointer"
                    onClick={() => setShowAll((v) => !v)}>
                    {showAll ? (
                        <>
                            <ChevronUp size={13} /> Show less
                        </>
                    ) : (
                        <>
                            <ChevronDown size={13} /> Show all {eps.length} episodes
                        </>
                    )}
                </button>
            )}
        </div>
    );
}

// ─── TMDB-only titles (not in the local library) ─────────────────────────────
// ids look like "tmdb-movie-123" / "tmdb-tv-456". Person page + Known For link
// here for titles the user does not own, so the details page can still render.
const TMDB_IMG = "https://image.tmdb.org/t/p";
const TMDB_ID_RE = /^tmdb-(movie|tv)-(\d+)$/;
const KEY_CREW_JOBS = ["Director", "Writer", "Screenplay", "Story", "Creator", "Producer", "Executive Producer", "Original Music Composer", "Director of Photography"];

async function fetchTmdbItem(fullId) {
    const match = TMDB_ID_RE.exec(fullId);
    if (!match) throw new Error("Media not found");
    const [, kind, tmdbId] = match;
    const isTv = kind === "tv";

    // Server-side proxy (uses the server's tmdbFetch) — the TMDB key never ships in the bundle.
    const d = await api.get(`/api/metadata/tmdb/${kind}/${tmdbId}`).catch(() => {
        throw new Error("Media not found");
    });
    if (!d) throw new Error("Media not found");

    const title = isTv ? d.name : d.title;
    const dateIso = (isTv ? d.first_air_date : d.release_date) || null;
    const year = dateIso ? parseInt(dateIso.slice(0, 4), 10) : null;
    const rating = d.vote_average ? Math.round(d.vote_average * 10) / 10 : null;

    const cast = (d.credits?.cast || []).slice(0, 24).map((c) => ({
        name: c.name,
        character: c.character,
        photo: c.profile_path ? `${TMDB_IMG}/w185${c.profile_path}` : null,
        tmdbPersonId: c.id,
    }));
    const crew = (d.credits?.crew || [])
        .filter((c) => KEY_CREW_JOBS.includes(c.job))
        .slice(0, 16)
        .map((c) => ({
            name: c.name,
            job: c.job,
            photo: c.profile_path ? `${TMDB_IMG}/w185${c.profile_path}` : null,
            tmdbPersonId: c.id,
        }));

    const trailer = (d.videos?.results || []).find((v) => v.type === "Trailer" && v.site === "YouTube")?.key || null;

    const metadata = {
        tmdbId: d.id,
        type: isTv ? "series" : "movie",
        title,
        originalTitle: isTv ? d.original_name : d.original_title,
        year,
        releaseDate: isTv ? null : dateIso,
        firstAirDate: isTv ? dateIso : null,
        overview: d.overview || null,
        rating,
        votes: d.vote_count || 0,
        runtime: isTv ? d.episode_run_time?.[0] || null : d.runtime || null,
        genres: (d.genres || []).map((g) => g.name),
        poster: d.poster_path ? `${TMDB_IMG}/w500${d.poster_path}` : null,
        backdrop: d.backdrop_path ? `${TMDB_IMG}/w1280${d.backdrop_path}` : null,
        tagline: d.tagline || null,
        status: d.status || null,
        language: d.original_language || null,
        trailer,
        cast,
        crew,
        imdbId: d.external_ids?.imdb_id || null,
        ratings: rating != null ? { tmdb: rating } : null,
        spokenLanguages: (d.spoken_languages || []).map((l) => ({ englishName: l.english_name, name: l.name })),
        originCountries: d.origin_country || (d.production_countries || []).map((c) => c.iso_3166_1),
        collection: d.belongs_to_collection ? { name: d.belongs_to_collection.name, tmdbId: d.belongs_to_collection.id } : null,
        financials: !isTv && (d.budget || d.revenue) ? { budget: d.budget || null, revenue: d.revenue || null } : null,
        ...(isTv ? { totalSeasons: d.number_of_seasons || null, totalEpisodes: d.number_of_episodes || null } : {}),
    };

    return {
        id: fullId,
        name: title,
        title,
        type: isTv ? "series" : "movie",
        notInLibrary: true,
        parsed: { type: isTv ? "series" : "movie", title, year },
        metadata,
        // empty seasons object → treated as a series (no Play button, no episode list)
        ...(isTv ? { seasons: {} } : {}),
    };
}

// ─── Main component ───────────────────────────────────────────────────────────
export default function MediaDetails() {
    const id = useMediaRouteId();
    const navigate = useNavigate();
    // Opened from a banner's "Remind me" button (?remind=1) → the reminder dialog opens by itself, once.
    const [searchParams, setSearchParams] = useSearchParams();
    const wantsRemind = searchParams.get("remind") === "1";
    const clearRemindParam = () =>
        setSearchParams(
            (p) => {
                p.delete("remind");
                return p;
            },
            { replace: true },
        );

    const { movies, series, anime, isInWatchlist, toggleWatchlist, isFavourite, toggleFavourite, logProgress, removeHistoryItem, fetchHistory } = useApi();

    const [item, setItem] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [overviewExpanded, setOverviewExpanded] = useState(false);
    const [imgError, setImgError] = useState(false);
    const [showTrailer, setShowTrailer] = useState(false);
    const [videoModalKey, setVideoModalKey] = useState(null);
    const [showNotInLibrary, setShowNotInLibrary] = useState(false);
    const [selectedSeasonNum, setSelectedSeasonNum] = useState(null);
    const episodesRef = useRef(null);

    // ── Floating action menu + Info modal ──────────────────────────────────────
    const [showActionMenu, setShowActionMenu] = useState(false);
    const [watched, setWatched] = useState(false);
    const actionBtnRef = useRef(null);
    const [shareToast, setShareToast] = useState(false);

    // id from URL is already the raw base64url string — no encode/decode needed.
    // React Router passes :id exactly as typed in the URL.
    // We used encodeURIComponent() when navigating, so decode once here.
    const decodedId = decodeURIComponent(id);

    // ── Scroll to top on every navigation ─────────────────────────────────────
    useEffect(() => {
        window.scrollTo({ top: 0, behavior: "instant" });
    }, [decodedId]);

    // ── Resolve item — context-first, network fallback ────────────────────────
    useEffect(() => {
        setImgError(false);
        setOverviewExpanded(false);

        // 1. Instant lookup from already-loaded context
        const contextItem = [...movies, ...series, ...anime].find((m) => m.id === decodedId || m.seriesKey === decodedId);
        if (contextItem) {
            setItem(contextItem);
            setLoading(false);
            setError(null);
            return;
        }

        // 2. Network fallback (deep-link / context not yet loaded)
        let cancelled = false;
        setLoading(true);
        setError(null);
        setItem(null);

        // tmdb-* ids = titles from the person page that are not in the library
        const request = TMDB_ID_RE.test(decodedId) ? fetchTmdbItem(decodedId) : getMediaById(decodedId);
        request
            .then((data) => {
                if (!cancelled) {
                    setItem(data?.file ?? data);
                    setLoading(false);
                }
            })
            .catch((err) => {
                if (!cancelled) {
                    setError(err.message);
                    setLoading(false);
                }
            });

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [decodedId, movies.length, series.length, anime.length]);

    // ── Reset selected season + resume position when item changes ────────────
    // FIX (Report-23): resumePos must be cleared synchronously when decodedId
    // changes so the play button shows "Play" (not stale "Resume") during the
    // network round-trip for the new item's history entry.
    useEffect(() => {
        setSelectedSeasonNum(null);
    }, [decodedId]);

    // ── Resume position — derived LIVE from the shared history cache ─────────
    // Same TanStack query as Continue Watching (useHistory), so it updates with
    // no reload: deleting this title from history on ANY device flips the
    // button back to "Play"; watching it on another device flips it to "Resume".
    // Completed titles are stored with position 0 → "Play".
    const { data: historyList = [] } = useHistory();
    const resumePos = useMemo(() => {
        const entry = historyList.find((h) => h.id === decodedId);
        return entry && entry.position > 0 ? entry.position : null;
    }, [historyList, decodedId]);

    // ── Derived values ─────────────────────────────────────────────────────────
    const isSeries = Boolean(item?.seasons);
    const isAnime = item?.type === "anime";
    const mediaType = isAnime ? "anime" : isSeries ? "series" : "movie";
    // Real TMDB namespace for reviews: an anime FILM is "movie", an anime SHOW is "tv" (mediaType alone cannot tell them apart).
    const reviewKind = isSeries ? "tv" : "movie";

    const m = item?.metadata;

    // Not-in-library titles that are still unreleased show a countdown in place of the "Not in library" button.
    // When it reaches zero (and the title still isn't in the library) the button takes over.
    const upcomingIso = item?.notInLibrary ? m?.releaseDate || m?.firstAirDate || null : null;
    const releaseCountdown = useCountdown(upcomingIso);
    const isUpcoming = Boolean(releaseCountdown && !releaseCountdown.done);

    const seasons = isSeries ? item?.seasons : null;

    // ── Selected season logic ──────────────────────────────────────────────────
    const seasonEntries = seasons ? Object.entries(seasons).sort(([a], [b]) => Number(a) - Number(b)) : [];
    // Season shown in the tabs + episode list. Defaults to the FIRST season so the
    // episode section is never empty on open. The hero only switches to season
    // mode once the user explicitly picks one (selectedSeasonNum).
    const shownSeasonNum = selectedSeasonNum ?? seasonEntries[0]?.[0] ?? null;
    const baseActiveSeason = shownSeasonNum != null && seasons ? seasons[shownSeasonNum] : null;

    // ── Watch state per episode (history is keyed by episode file id) ───────────
    // Live: same TanStack cache as Continue Watching, so ticks / badges / buttons
    // update with no reload when progress changes on any device.
    const historyById = useMemo(() => new Map(historyList.map((h) => [h.id, h])), [historyList]);
    // Most recently watched episode of THIS series → "Last watched" marker.
    const lastWatched = useMemo(() => {
        if (!seasons) return null;
        let best = null;
        for (const [num, s] of Object.entries(seasons)) {
            for (const ep of s.episodes || []) {
                const h = ep.id ? historyById.get(ep.id) : null;
                if (!h) continue;
                const t = new Date(h.watchedAt).getTime() || 0;
                if (!best || t > best.t) best = { t, id: ep.id, season: num };
            }
        }
        return best;
    }, [seasons, historyById]);

    // ── Episode ratings (OMDb) load in the background on the server ────────────────────────────
    // A season without a `rating` key has not been loaded yet. The list the page started from may be older than the
    // server's data, so re-read just the `seasons` object from the backend (no OMDb call from the browser) every few
    // seconds, at most 12 times, until every season is loaded.
    const [ratingsPollDone, setRatingsPollDone] = useState(false); // true once the polls below are used up
    // Pending = some season has no IMDb data yet, or no season has any TMDB episode rating yet (the backend fills it in right after).
    const episodeRatingsPending = Boolean(
        isSeries &&
            !item?.notInLibrary &&
            m?.imdbId &&
            seasonEntries.length > 0 &&
            (seasonEntries.some(([, s]) => s.rating === undefined) || !seasonEntries.some(([, s]) => (s.episodes || []).some((ep) => typeof ep.tmdbRating === "number"))),
    );
    useEffect(() => {
        if (!episodeRatingsPending) return;
        setRatingsPollDone(false);
        let cancelled = false;
        let tries = 0;
        let timer;
        const tick = async () => {
            tries++;
            try {
                const data = await getMediaById(decodedId);
                const next = data?.file ?? data;
                if (!cancelled && next?.seasons) setItem((prev) => (prev ? { ...prev, seasons: next.seasons } : prev));
            } catch {
                /* try again next tick */
            }
            if (cancelled) return;
            if (tries < 12) timer = setTimeout(tick, tries === 1 ? 4000 : 10000);
            else setRatingsPollDone(true); // stop the skeleton: data never arrived (see server log "[OMDb]")
        };
        timer = setTimeout(tick, 1500);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [episodeRatingsPending, decodedId]);

    // ── Lazy season refresh (metadata upgrade, feature 10) ──────────────────────
    // baseActiveSeason is whatever grouper.js cached at scan time (untouched —
    // standing constraint, grouper.js is never modified). If that season came
    // back with zero episodes (TMDB miss at scan time, or a season TMDB added
    // since), auto-fetch it here via the new on-demand endpoint. A manual
    // refresh button (below, in the Episodes section) can also trigger this
    // for any season, not just empty ones.
    const seasonNeedsAutoRefresh = Boolean(baseActiveSeason && (!baseActiveSeason.episodes || baseActiveSeason.episodes.length === 0));
    const {
        data: freshSeasonData,
        refetch: refetchSeason,
        isFetching: seasonRefreshing,
    } = useSeasonDetail(m?.tmdbId, shownSeasonNum, { enabled: Boolean(m?.tmdbId && shownSeasonNum != null && seasonNeedsAutoRefresh) });

    // Merge: file-backed episodes (id/streamUrl/size) always come from
    // baseActiveSeason and are NEVER overwritten — only TMDB-side fields
    // (title/overview/airDate/runtime/still/rating) get refreshed per episode
    // number. If baseActiveSeason had no episodes at all, the fresh TMDB
    // episode list is shown as-is (informational — nothing to play yet, but
    // at least the season isn't a dead end).
    const shownSeason = useMemo(() => {
        const fresh = freshSeasonData?.season;
        if (!fresh) return baseActiveSeason;
        if (!baseActiveSeason) return fresh;
        const freshByEp = new Map((fresh.episodes || []).map((e) => [e.episode, e]));
        const hasBaseEpisodes = (baseActiveSeason.episodes || []).length > 0;
        const mergedEpisodes = hasBaseEpisodes
            ? baseActiveSeason.episodes.map((ep) => {
                  const f = freshByEp.get(ep.episode);
                  // when OMDb ratings are loaded for this season (season.rating !== undefined) the episode keeps its OMDb rating
                  return f ? { ...ep, title: f.title, overview: f.overview, airDate: f.airDate, runtime: f.runtime, still: f.still, rating: m?.imdbId ? ep.rating : f.rating } : ep;
              })
            : (fresh.episodes || []).map((e) => (m?.imdbId ? { ...e, rating: null } : e)); // never show TMDB episode ratings when IMDb (OMDb) is the source
        return {
            ...baseActiveSeason,
            name: fresh.name || baseActiveSeason.name,
            overview: fresh.overview || baseActiveSeason.overview,
            poster: fresh.poster || baseActiveSeason.poster,
            episodeCount: mergedEpisodes.length,
            episodes: mergedEpisodes,
        };
    }, [baseActiveSeason, freshSeasonData, m?.imdbId]);
    // Hero-facing season: null until the user picks one, so the hero keeps showing the series.
    const activeSeason = selectedSeasonNum != null ? shownSeason : null;
    const activeStats = shownSeason ? seasonStats(shownSeason, historyById) : null;

    // Hero values — override with season data when a season is selected
    const title = activeSeason ? activeSeason.name || `Season ${selectedSeasonNum}` : m?.title || item?.title || item?.name || "Unknown";
    const originalTitle = !activeSeason && m?.originalTitle !== (m?.title || item?.title || item?.name || "Unknown") ? m?.originalTitle : null;
    const overview = activeSeason ? activeSeason.overview || m?.overview : m?.overview;
    const poster = activeSeason ? activeSeason.poster || m?.poster : m?.poster;
    const backdrop = m?.backdrop;
    const year = m?.year;
    const rating = m?.rating;
    // Rating under the poster is IMDb (from the backend's OMDb data), not TMDB.
    const posterRating = typeof m?.ratings?.imdb === "number" ? m.ratings.imdb : null;
    const posterVotes = parseInt(m?.ratings?.imdbVotes, 10) || null;

    const releaseIso = m?.releaseDate || m?.firstAirDate || null;
    const releaseDateFmt = fmtDate(releaseIso);
    const releaseDateLabel = m?.firstAirDate ? "First Aired" : "Released";
    const runtime = fmtRuntime(m?.runtime);
    const genres = m?.genres || item?.category || [];
    const cast = m?.cast || [];
    const crew = m?.crew || [];
    const trailerKey = m?.trailer;
    const tagline = m?.tagline;
    const partNum = !isSeries ? (item?.parsed?.part ?? null) : null;

    // ── certification (age rating) + production companies ────────────────────
    // certifications shape from backend: { "US": [{certification, meaning,
    // order}], "GB": [...], ... } — prefer US, fall back to whichever
    // country actually has data (matches backend's own default preference).
    const allCertifications = m?.certifications && typeof m.certifications === "object" ? m.certifications : null;
    const certification = useMemo(() => {
        if (!allCertifications) return null;
        return allCertifications.US?.[0] ?? Object.values(allCertifications)[0]?.[0] ?? null;
    }, [allCertifications]);
    const productionCompanies = Array.isArray(m?.production_companies) ? m.production_companies : [];

    // ── New: ratings / reviews / videos ───────────────────────────────────────
    const ratings = m?.ratings ?? null;
    const imdbId = m?.imdbId ?? null;
    const videos = Array.isArray(m?.videos) ? m.videos : [];

    // ── New (metadata upgrade, v18/v19): languages, origin, collection,
    // financials, episode schedule — all optional, all null/[]-safe.
    const spokenLanguages = Array.isArray(m?.spokenLanguages) ? m.spokenLanguages : [];
    const originCountries = Array.isArray(m?.originCountries) ? m.originCountries : [];
    const collection = m?.collection ?? null;
    const financials = m?.financials ?? null;
    const episodeSchedule = m?.episodeSchedule ?? null;

    // ── Hero redesign: quality label + watchlist/favourite ──
    const qualityLabel = [item?.parsed?.resolution ?? item?.parsed?.quality, item?.parsed?.source].filter(Boolean).join(" ") || null;
    const favId = item?.id ?? decodedId;
    const watchlisted = isInWatchlist(favId);
    const favourited = isFavourite(favId);
    const listPayload = { name: m?.title || item?.title || item?.name, poster: m?.poster ?? null, type: isSeries ? "series" : "movie", year: m?.year ?? null, rating: m?.rating ?? null };

    const overviewLong = overview && overview.length > 220;

    const parsedLangs = item?.parsed?.languages;
    const isDualAudio = item?.parsed?.dualAudio || item?.parsed?.multiAudio || (parsedLangs && parsedLangs.length > 1);
    const isMultiAudio = item?.parsed?.multiAudio || (parsedLangs && parsedLangs.length > 2);
    const audioLabel = isDualAudio ? (isMultiAudio ? "Multi Audio" : "Dual Audio") : null;
    const primaryLangDisplay = parsedLangs?.length > 0 ? parsedLangs.map(langName).join(" / ") : langName(m?.language);
    const heroLang = langName(m?.language);

    // relatedParts (franchise-title-heuristic "More X" row) removed — superseded
    // by the Collection section in RelatedSections.jsx, which matches via the
    // real metadata.collection.tmdbId (already fetched by tmdb.js) instead of
    // guessing from the title string. Falls back to the same text heuristic
    // internally when a title has no TMDB-linked collection, so no matching
    // capability was lost, just relocated + made more accurate.

    // ── Handlers ───────────────────────────────────────────────────────────────

    /**
     * handlePlayMovie — navigates to the player with the movie's file ID.
     *
     * BUG FIX: was navigating to `/stream/${id}` which is a backend URL,
     * not a React Router route. Corrected to `/player/:id`.
     *
     * The ID is already a base64url string (URL-safe). We still wrap it in
     * encodeURIComponent so React Router gets a clean single-segment param.
     */
    const handlePlayMovie = () => {
        navigate(`/player/${routeId(decodedId)}`, {
            state: resumePos != null ? { knownResumePosition: resumePos } : undefined,
        });
    };

    /**
     * handlePlayEpisode — navigates to the player with a specific episode file ID.
     * Called from EpisodeItem inside the EpisodesAccordion.
     */
    const handlePlayEpisode = (epId) => {
        navigate(`/player/${routeId(epId)}`);
    };

    /**
     * handleToggleWatched — Episode Rating panel ✓ button, driven by the shared history.
     *  watched   → removes the episode from history (the "last watched" marker and the grid selection follow)
     *  unwatched → records it as fully watched (position = duration → the server flags it completed)
     */
    const handleToggleWatched = async (ep, isWatchedNow) => {
        if (!ep?.id) return;
        try {
            if (isWatchedNow) {
                await removeHistoryItem(ep.id);
            } else {
                const duration = ep.runtime ? ep.runtime * 60 : 3600;
                await logProgress(ep.id, {
                    name: `${m?.title || item?.title || "Episode"} · S${ep.parsed?.season ?? ""}E${ep.episode ?? ""}`.trim(),
                    type: item?.type || "series",
                    poster: ep.still || m?.poster || null,
                    streamUrl: ep.streamUrl || null,
                    position: duration,
                    duration,
                });
            }
        } finally {
            fetchHistory?.(); // refresh the shared history cache so every watched marker updates
        }
    };

    /**
     * handleSeasonSelect — selects a season, updates hero, scrolls to episodes
     */
    const handleSeasonSelect = (seasonNum) => {
        setSelectedSeasonNum(seasonNum);
        setTimeout(() => {
            episodesRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 50);
    };

    // Movies: the file itself. Series: prefer the currently open episode,
    // else fall back to the first episode of the first season — mediaInfo
    // (ffprobe) is only ever recorded per-file, never per-series.
    const infoTargetId = item?.notInLibrary ? null : !isSeries ? decodedId : ((activeSeason?.episodes || seasonEntries[0]?.[1]?.episodes || [])[0]?.id ?? null);

    if (loading) return <MediaDetailsSkeleton />;

    // ── Error ──────────────────────────────────────────────────────────────────
    if (error || !item) {
        return (
            <div className="min-h-[60vh] flex flex-col items-center justify-center gap-4">
                {isSeries ? <Tv size={48} className="text-base-content/58" /> : <Film size={48} className="text-base-content/58" />}
                <p className="text-base-content/80">Media not found</p>
            </div>
        );
    }

    // ─────────────────────────────────────────────────────────────────────────
    return (
        <div className="min-h-screen -m-4 sm:-m-6 lg:-m-8">
            {/* ── Backdrop + Hero ──────────────────────────────────────────── */}
            <div className="relative">
                {/* Backdrop */}
                <div className="absolute inset-x-0 top-0 h-[70dvh] min-h-[80dvh] max-h-[90dvh] sm:h-[48vh] sm:max-h-140 pointer-events-none" style={{ zIndex: 0 }}>
                    {backdrop && !imgError ? (
                        <img src={backdrop} alt={title} className="w-full h-full object-cover object-top" onError={() => setImgError(true)} />
                    ) : (
                        <div className="w-full h-full bg-linear-to-br from-primary/20 via-base-300 to-base-200" />
                    )}
                    <div className="absolute inset-0 bg-linear-to-t from-base-100 via-base-100/75 to-transparent" />
                    <div className="absolute inset-0 bg-linear-to-r from-base-100/95 via-base-100/40 to-transparent hidden sm:block" />
                </div>

                {/* Hero content — mobile: poster + title block side by side, everything else full width.
                    sm+: poster left (spans both rows), info stacked on the right. */}
                <div className="relative px-4 sm:px-6 md:px-8 lg:px-12 pt-6 sm:pt-10 pb-8" style={{ zIndex: 1 }}>
                    <div className="grid grid-cols-1 sm:grid-cols-[11rem_1fr] md:grid-cols-[13rem_1fr] lg:grid-cols-[14rem_1fr] sm:grid-rows-[auto_1fr] sm:gap-x-8 max-w-6xl">
                        {/* ── Poster ──────────────────────────────────────── */}
                        <div className="w-44 mx-auto sm:w-auto sm:mx-0 sm:row-span-2 min-w-0">
                            <div className="aspect-2/3 rounded-2xl overflow-hidden shadow-2xl bg-base-300">
                                {poster ? (
                                    <img src={poster} alt={title} className="w-full h-full object-cover" />
                                ) : (
                                    <div className="w-full h-full flex items-center justify-center">
                                        {isSeries ? <Tv size={40} className="text-base-content/58" /> : <Film size={40} className="text-base-content/58" />}
                                    </div>
                                )}
                            </div>

                            {/* Rating below poster — IMDb (ratings.imdb / ratings.imdbVotes), all screen sizes, bar width matches poster */}
                            {posterRating != null && (
                                <div className="mt-3 px-0.5">
                                    <div className="flex items-end justify-between mb-1.5">
                                        <div className="flex items-baseline gap-1">
                                            <span className="text-base font-bold text-base-content">{posterRating.toFixed(1)}</span>
                                            <span className="text-xs text-base-content/60">/ 10</span>
                                        </div>
                                        {posterVotes ? <span className="text-[11px] text-base-content/60">{fmtVotes(posterVotes)} votes</span> : null}
                                    </div>
                                    <RatingBar rating={posterRating} />
                                </div>
                            )}
                        </div>

                        {/* ── Title block ─────────────────────────────────── */}
                        <div className="min-w-0 self-start mt-5 sm:mt-0">
                            <div className="flex flex-wrap gap-1.5 mb-2.5">
                                <Badge className={isAnime ? "bg-secondary text-secondary-content" : isSeries ? "bg-accent text-accent-content" : "bg-primary text-primary-content"}>
                                    {isAnime ? "Anime" : isSeries ? "Series" : "Movie"}
                                </Badge>
                                {m?.status && <Badge className="bg-base-300/80 text-base-content/80 border border-white/5">{m.status}</Badge>}
                                {certification && (
                                    <Badge className="bg-base-300/80 text-base-content/80 border border-white/5" title={certification.meaning || undefined}>
                                        {certification.certification}
                                    </Badge>
                                )}
                                {partNum != null && <Badge className="bg-secondary/20 text-secondary">Part {partNum}</Badge>}
                                {heroLang && <Badge className="bg-base-300/80 text-success border border-white/5">{heroLang}</Badge>}
                                {audioLabel && <Badge className="bg-success/15 text-success">{audioLabel}</Badge>}
                                {qualityLabel && <Badge className="bg-base-300/80 text-base-content/80 border border-white/5">{qualityLabel}</Badge>}
                            </div>

                            {activeSeason && (
                                <button
                                    onClick={() => setSelectedSeasonNum(null)}
                                    className="text-xs text-base-content/72 hover:text-primary transition-colors mb-1 flex items-center gap-1 cursor-pointer">
                                    <ChevronLeft size={12} />
                                    {m?.title || item?.title || item?.name}
                                </button>
                            )}
                            <h1 className="text-2xl sm:text-3xl lg:text-4xl xl:text-[2.75rem] font-bold text-white leading-tight mb-1 tracking-tight">
                                {activeSeason ? (
                                    <>
                                        {m?.title || item?.title || item?.name} <span className="text-white/75">({activeSeason.name || `Season ${selectedSeasonNum}`})</span>
                                    </>
                                ) : (
                                    title
                                )}
                            </h1>
                            {originalTitle && <p className="text-xs text-base-content/66 mb-2 font-medium">{originalTitle}</p>}
                            {tagline && <p className="text-sm text-base-content/80 italic mb-3">{tagline}</p>}

                            {/* Meta row — plain text, no icons */}
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] sm:text-sm text-base-content/85">
                                {(releaseDateFmt || year) && <span className="w-full sm:w-auto">{releaseDateFmt ?? year}</span>}
                                {runtime && <span>{runtime}</span>}
                                {heroLang && <span>{heroLang}</span>}
                                {isSeries && m?.totalSeasons && (
                                    <span>
                                        {m.totalSeasons} {m.totalSeasons === 1 ? "season" : "seasons"}
                                        {m?.totalEpisodes && ` · ${m.totalEpisodes} episodes`}
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* ── Ratings, genres, actions, overview ──────────── */}
                        <div className="sm:col-start-2 min-w-0 mt-4 sm:mt-3 self-start">
                            {/* Inline rating badges — IMDb / RT / TMDB */}
                            {ratings && (ratings.tmdb != null || ratings.imdb != null || ratings.rottenTomatoes) && (
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mb-3">
                                    {ratings.imdb != null && (
                                        <div className="flex items-center gap-1.5 py-1">
                                            <img src={assets.imdbIcon} className="w-6" alt="IMDb Icon" />
                                            <span className="text-xs md:text-[0.8rem] font-bold text-[#f5c518]">{ratings.imdb}</span>
                                        </div>
                                    )}
                                    {ratings.rottenTomatoes && (
                                        <div className="flex items-center gap-1.5 py-1">
                                            <img src={assets.rottenTomatoes} className="w-4.5" alt="Rotten Tomatoes Icon" />
                                            <span className="text-xs md:text-[0.8rem] font-bold text-[#fa320a]">{ratings.rottenTomatoes}</span>
                                        </div>
                                    )}
                                    {ratings.tmdb != null && (
                                        <div className="flex items-center gap-1.5 py-1">
                                            <img src={assets.tmdbIcon} className="w-6" alt="TMDB Icon" />
                                            <span className="text-xs md:text-[0.8rem] font-bold text-[#01b4e4]">{ratings.tmdb}</span>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Genre tags */}
                            {genres.length > 0 && (
                                <div className="flex flex-wrap gap-1.5 mb-4">
                                    {genres.map((g) => (
                                        <Link
                                            key={g}
                                            to={`/category/${encodeURIComponent(g)}`}
                                            className="text-xs font-medium px-2.5 py-1 rounded-md bg-base-300/80 text-base-content/86 border border-white/5 hover:border-primary/40 hover:text-primary transition-colors">
                                            {g}
                                        </Link>
                                    ))}
                                </div>
                            )}

                            {/* Upcoming + not in library → release countdown, on its own row above the buttons */}
                            {item.notInLibrary && isUpcoming && <ReleaseCountdown t={releaseCountdown} />}

                            {/* Action buttons — phones: Play full width, then Trailer / Watchlist / ♥ / ⋮ on one row. sm+: single row. */}
                            <div className="flex flex-wrap items-center gap-2 mb-5">
                                {/* Not in library — replaces Play for titles opened from the person page (once released) */}
                                {item.notInLibrary && !isUpcoming && (
                                    <button
                                        onClick={() => setShowNotInLibrary(true)}
                                        className="btn gap-2 px-6 rounded-lg w-full sm:w-auto border border-white/10 bg-base-300 text-base-content/80 hover:bg-base-200 hover:border-white/25 cursor-pointer"
                                        aria-haspopup="dialog">
                                        <Info size={16} />
                                        Not in library
                                    </button>
                                )}

                                {/* Play button — movies only (series use the episode list below) */}
                                {!isSeries && !item.notInLibrary && (
                                    <button
                                        onClick={handlePlayMovie}
                                        className="btn btn-primary gap-2 px-6 rounded-lg w-full sm:w-auto border-none shadow-lg shadow-primary/25 hover:shadow-primary/40 transition-all cursor-pointer">
                                        <Play size={16} fill="currentColor" />
                                        {resumePos ? "Resume" : "Play"}
                                    </button>
                                )}

                                {trailerKey && (
                                    <button
                                        onClick={() => setShowTrailer(true)}
                                        className="btn gap-2 rounded-lg flex-1 sm:flex-none border border-white/10 bg-base-300/80 hover:bg-base-200 cursor-pointer">
                                        <Play size={13} fill="currentColor" /> Trailer
                                    </button>
                                )}

                                {/* Remind Me + — upcoming (unreleased, not-in-library) titles only. Opens a confirm dialog. */}
                                {item.notInLibrary && isUpcoming && (
                                    <RemindMe
                                        mediaId={decodedId}
                                        title={m?.title || item.title}
                                        poster={m?.poster || null}
                                        releaseDate={upcomingIso}
                                        isSeries={isSeries}
                                        autoOpen={wantsRemind}
                                        onAutoOpen={clearRemindParam}>
                                        {({ reminded, open }) => (
                                            <button
                                                type="button"
                                                onClick={open}
                                                aria-haspopup="dialog"
                                                className={`btn gap-2 rounded-lg flex-1 sm:flex-none border border-white/10 bg-base-300/80 hover:bg-base-200 cursor-pointer ${reminded ? "border-primary text-primary" : ""}`}>
                                                {reminded ? (
                                                    <>
                                                        Reminder on <BellRing size={14} />
                                                    </>
                                                ) : (
                                                    <>
                                                        Remind Me <Plus size={14} />
                                                    </>
                                                )}
                                            </button>
                                        )}
                                    </RemindMe>
                                )}

                                <button
                                    onClick={() => toggleWatchlist(favId, listPayload)}
                                    className={`btn gap-1.5 rounded-lg flex-1 sm:flex-none border border-white/10 bg-base-300/80 hover:bg-base-200 cursor-pointer ${watchlisted ? "text-accent border-accent/40" : ""}`}>
                                    {watchlisted ? <Check size={14} /> : <Plus size={14} />}
                                    Watchlist
                                </button>

                                <button
                                    onClick={() => toggleFavourite(favId, listPayload)}
                                    aria-label="Favourite"
                                    aria-pressed={favourited}
                                    className="btn btn-square rounded-lg shrink-0 border border-white/10 bg-base-300/80 hover:bg-base-200 cursor-pointer">
                                    <Heart size={16} className={favourited ? "text-error fill-error" : "text-base-content/80"} />
                                </button>

                                <button
                                    ref={actionBtnRef}
                                    onClick={() => setShowActionMenu((v) => !v)}
                                    className={`btn btn-square rounded-lg shrink-0 border border-white/10 bg-base-300/80 hover:bg-base-200 transition-colors cursor-pointer ${showActionMenu ? "text-primary border-primary bg-primary/10" : "text-base-content/84"}`}
                                    title="More options"
                                    aria-haspopup="menu"
                                    aria-expanded={showActionMenu}>
                                    <MoreVertical size={17} />
                                </button>
                            </div>

                            {/* Overview — phones clamp to 3 lines with Read more; sm+ always full */}
                            {overview && (
                                <div className="max-w-3xl">
                                    <p className={`text-sm sm:text-base text-base-content/88 leading-relaxed ${overviewExpanded ? "" : "line-clamp-3 sm:line-clamp-none"}`}>{overview}</p>
                                    {overviewLong && (
                                        <button onClick={() => setOverviewExpanded((v) => !v)} className="sm:hidden mt-1 text-sm font-semibold text-primary cursor-pointer">
                                            {overviewExpanded ? "Show less" : "Read more"}
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>
            {/* ── Page body ────────────────────────────────────────────────── */}
            <div className="relative z-1 space-y-8 px-4 sm:px-8 lg:px-12 pb-20">
                <Divider />
                <div className="mt-6">
                    <CastAndCrew metadata={item.notInLibrary ? m : undefined} />
                </div>

                {/* ── Seasons (scrollable tab row) ─────────────────────────── */}
                {isSeries && seasonEntries.length > 0 && (
                    <section className="w-full">
                        <SeasonTabs
                            seasonEntries={seasonEntries}
                            selectedNum={shownSeasonNum}
                            lastNum={lastWatched?.season ?? null}
                            historyById={historyById}
                            seriesTitle={m?.title || item?.title || item?.name || "Unknown"}
                            onSelect={handleSeasonSelect}
                        />
                    </section>
                )}

                {/* ── Episode schedule (metadata upgrade, v18) ────────────────── */}
                {isSeries && episodeSchedule && (episodeSchedule.nextEpisode || (episodeSchedule.lastAirDate && m?.status !== "Ended" && m?.status !== "Canceled")) && (
                    <section className="w-full">
                        <SectionHeading icon={CalendarClock}>Episode Schedule</SectionHeading>
                        {episodeSchedule.nextEpisode ? (
                            <div className="bg-base-200 rounded-xl border border-white/5 px-4 py-3.5 flex items-center gap-3">
                                <div className="w-10 h-10 rounded-lg bg-primary/15 flex items-center justify-center shrink-0">
                                    <CalendarClock size={18} className="text-primary" />
                                </div>
                                <div className="min-w-0">
                                    <p className="text-sm font-semibold text-base-content">
                                        S{String(episodeSchedule.nextEpisode.season).padStart(2, "0")}E{String(episodeSchedule.nextEpisode.episode).padStart(2, "0")} ·{" "}
                                        {episodeSchedule.nextEpisode.name}
                                    </p>
                                    <p className="text-xs text-base-content/66 mt-0.5">Airs {fmtDate(episodeSchedule.nextEpisode.airDate) || episodeSchedule.nextEpisode.airDate}</p>
                                </div>
                            </div>
                        ) : (
                            <div className="bg-base-200 rounded-xl border border-white/5 px-4 py-3.5 text-sm text-base-content/70">
                                {m?.status === "Ended" || m?.status === "Canceled" ? "Series complete" : "No upcoming episode scheduled"}
                            </div>
                        )}
                    </section>
                )}

                {/* ── Episodes (shown only after a season is selected) */}
                {isSeries && shownSeason && (
                    <section ref={episodesRef} className="w-full scroll-mt-20">
                        <div className="flex items-center justify-between gap-3 mb-3">
                            <div className="[&>h2]:mb-0 min-w-0">
                                <SectionHeading icon={Clapperboard}>
                                    Episodes
                                    <span className="ml-1 text-sm font-normal text-base-content/72">
                                        {shownSeason.name || `Season ${shownSeasonNum}`} · {activeStats?.watched ?? 0} of {activeStats?.total ?? 0} watched
                                    </span>
                                </SectionHeading>
                            </div>
                            {m?.tmdbId && (
                                <button
                                    onClick={() => refetchSeason()}
                                    disabled={seasonRefreshing}
                                    title="Re-fetch this season's TMDB data"
                                    className="shrink-0 flex items-center gap-1.5 text-xs font-medium text-base-content/60 hover:text-primary disabled:opacity-50 transition-colors cursor-pointer px-2 py-1 rounded-md hover:bg-white/5">
                                    <RefreshCw size={13} className={seasonRefreshing ? "animate-spin" : ""} />
                                    {seasonRefreshing ? "Refreshing…" : "Refresh"}
                                </button>
                            )}
                        </div>
                        <EpisodesAccordion key={shownSeasonNum} season={shownSeason} onPlay={handlePlayEpisode} historyById={historyById} lastWatchedId={lastWatched?.id ?? null} />
                    </section>
                )}

                {/* ── Episode Rating (series only) ─────────────────────────── */}
                {isSeries && !item.notInLibrary && seasonEntries.length > 0 && (
                    <EpisodeRatingSection seasons={seasons} polling={episodeRatingsPending && !ratingsPollDone} seriesTitle={m?.title || item.title} tmdbId={m?.tmdbId} ratings={ratings} historyById={historyById} lastWatchedId={lastWatched?.id ?? null} onPlayEpisode={handlePlayEpisode} onToggleWatched={handleToggleWatched} />
                )}

                {/* ── Ratings: TMDB / IMDb (with votes), Rotten Tomatoes, Metascore ── */}
                {ratings && (ratings.tmdb != null || ratings.imdb != null || ratings.rottenTomatoes || ratings.metascore != null) && (
                    <>
                        <Divider />
                        <RatingsSection ratings={ratings} />
                    </>
                )}

                {/* ── Reviews ── own review system (reviews · reactions · discussions), data in reviews.json — see Reviews.jsx ── */}
                {m?.tmdbId && (
                    <>
                        <Divider />
                        <Reviews key={`${reviewKind}:${m.tmdbId}`} tmdbId={m.tmdbId} mediaType={mediaType} kind={reviewKind} title={m?.title || item?.title || item?.name} poster={m?.poster} backdrop={m?.backdrop} />
                    </>
                )}

                {/* ── Trailers & Extras ─────────────────────────────────────── */}
                {videos.length > 0 && (
                    <>
                        <Divider />
                        <TrailersSection videos={videos} onPlay={(key) => setVideoModalKey(key)} />
                    </>
                )}

                {/* ── Production companies ──────────────────────────────────── */}
                {productionCompanies.length > 0 && (
                    <>
                        <Divider />
                        <ProductionCompaniesSection companies={productionCompanies} />
                    </>
                )}

                <Divider />

                {/* ── Details grid ─────────────────────────────────────────── */}
                {m && (
                    <section className="w-full">
                        <SectionHeading icon={Info}>Details</SectionHeading>
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                            <DetailCell icon={Calendar} iconClass="text-blue-400" label={releaseDateLabel} value={releaseDateFmt || (year ? String(year) : null)} />
                            <DetailCell icon={Globe} iconClass="text-emerald-400" label="Language" value={primaryLangDisplay} note={audioLabel} />
                            <DetailCell icon={Clock} iconClass="text-orange-400" label="Runtime" value={runtime} />
                            <DetailCell icon={Star} iconClass="text-warning" label="Rating" value={rating != null ? `${rating} / 10` : null} />
                            <DetailCell icon={Hash} iconClass="text-violet-400" label="Votes" value={m.votes ? m.votes.toLocaleString() : null} />
                            <DetailCell icon={Award} iconClass="text-pink-400" label="Status" value={m.status} />
                            {partNum != null && <DetailCell icon={Layers} iconClass="text-secondary" label="Part" value={`Part ${partNum}`} />}
                            {isSeries && <DetailCell icon={Tv} iconClass="text-accent" label="Seasons" value={m.totalSeasons} />}
                            {isSeries && <DetailCell icon={Clapperboard} iconClass="text-primary" label="Episodes" value={m.totalEpisodes} />}
                            <DetailCell
                                icon={Languages}
                                iconClass="text-cyan-400"
                                label="Spoken Languages"
                                value={
                                    spokenLanguages.length
                                        ? spokenLanguages
                                              .map((l) => l.englishName || l.name)
                                              .filter(Boolean)
                                              .join(" · ")
                                        : null
                                }
                            />
                            <DetailCell
                                icon={MapPin}
                                iconClass="text-rose-400"
                                label="Origin"
                                value={originCountries.length ? originCountries.map((cc) => `${flagEmoji(cc) ? flagEmoji(cc) + " " : ""}${cc}`).join(" · ") : null}
                            />
                            <DetailCell icon={DollarSign} iconClass="text-green-400" label="Budget (USD)" value={fmtCurrency(financials?.budget)} />
                            <DetailCell icon={DollarSign} iconClass="text-lime-400" label="Revenue (USD)" value={fmtCurrency(financials?.revenue)} />
                            <DetailCell
                                icon={Layers}
                                iconClass="text-indigo-400"
                                label="Collection"
                                value={collection?.name && collection.name.trim().toLowerCase() !== (title || "").trim().toLowerCase() ? collection.name : null}
                            />
                        </div>
                    </section>
                )}

                <Divider />

                {/* ── Similar media ─────────────────────────────────────────── */}
                <RelatedSections currentId={decodedId} genres={genres} mediaType={mediaType} />
            </div>

            {/* ── Trailer modal ─────────────────────────────────────────────── */}
            {showTrailer && trailerKey && <TrailerModal trailerKey={trailerKey} onClose={() => setShowTrailer(false)} />}
            {videoModalKey && <TrailerModal trailerKey={videoModalKey} onClose={() => setVideoModalKey(null)} />}
            {showNotInLibrary && (
                <NotInLibraryModal
                    title={title}
                    poster={poster}
                    isSeries={isSeries}
                    onClose={() => setShowNotInLibrary(false)}
                    onOpenSettings={() => {
                        setShowNotInLibrary(false);
                        navigate("/settings");
                    }}
                />
            )}

            {/* ── Floating 3-dot menu — same component/design/items as MediaCard & HistoryCard ── */}
            <FloatingActionMenu
                open={showActionMenu}
                anchorRef={actionBtnRef}
                onClose={() => setShowActionMenu(false)}
                media={{ id: decodedId, title, poster, type: mediaType }}
                watched={watched}
                onToggleWatched={() => setWatched((v) => !v)}
                infoId={infoTargetId}
                onCopyFallback={() => {
                    setShareToast(true);
                    setTimeout(() => setShareToast(false), 2200);
                }}
            />

            {/* ── Share toast (clipboard fallback confirmation) ──────────────── */}
            {shareToast && (
                <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-100 flex items-center gap-2 px-4 py-2.5 rounded-full bg-[oklch(15%_0.01_260/0.97)] backdrop-blur-md shadow-2xl border border-white/10">
                    <Link2 size={14} className="text-primary shrink-0" />
                    <span className="text-xs font-medium text-white/92">Link copied to clipboard</span>
                </div>
            )}
        </div>
    );
}
