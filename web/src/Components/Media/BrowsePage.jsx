import { useState, useMemo, useEffect, useRef } from "react";
import { SlidersHorizontal } from "lucide-react";
import MediaCard from "./MediaCard";
import MediaRow from "./MediaRow";
import { BrowseHeroBanner, BrowseCollectionBanner, BrowseInsightBanner, PB_ACCENTS, HERO_SIZE } from "../Layout/Banner";

/**
 * BrowsePage — shared body of the Movies / Series / Anime pages.
 *   Header → hero banner → "Recently added" row → collection banner → "Top rated" row →
 *   insight banner → top-genre row → "Browse all" (genre bar + sort + infinite grid).
 * MediaCard / MediaRow / HorizontalCard are used exactly as they are.
 */

const DAY = 86400000;
const scrollToBrowse = () => document.getElementById("browse-all")?.scrollIntoView({ behavior: "smooth", block: "start" });
const addedAt = (x) => (x.dateAdded ? new Date(x.dateAdded).getTime() : 0);
const ratingOf = (x) => Number(x.metadata?.rating ?? x.rating ?? 0) || 0;
const yearOf = (x) => Number(x.metadata?.year ?? x.year ?? 0) || 0;
const titleOf = (x) => x.metadata?.title ?? x.title ?? "";
const posterOf = (x) => x.metadata?.poster ?? x.poster ?? null;
const backdropOf = (x) => x.metadata?.backdrop ?? x.metadata?.backdropUrl ?? x.backdrop ?? null;

function buildGroups(items) {
    const map = new Map();
    items.forEach((it) => (it.metadata?.genres ?? []).forEach((g) => map.set(g, [...(map.get(g) ?? []), it])));
    return [...map.entries()]
        .map(([name, list]) => ({ name, items: [...list].sort((a, b) => ratingOf(b) - ratingOf(a)) }))
        .sort((a, b) => b.items.length - a.items.length);
}

function buildStats(items, plural, groups) {
    const now = Date.now();
    // Insight-banner artwork: wide backdrop when the library has it, poster otherwise. A title is used for ONE slide only: slides are
    // filled in order, each takes its best-rated title not used by an earlier slide (none left → no artwork, never a repeat).
    const usedArt = new Set();
    const art = (list) => {
        const ranked = [...list].sort((a, b) => ratingOf(b) - ratingOf(a)).filter((x) => backdropOf(x) ?? posterOf(x));
        const pick = ranked.find((x) => !usedArt.has(x.id ?? x.seriesKey ?? titleOf(x)));
        if (!pick) return null;
        usedArt.add(pick.id ?? pick.seriesKey ?? titleOf(pick));
        return backdropOf(pick) ?? posterOf(pick);
    };
    const count = (fn) => items.filter(fn);
    const defs = [
        ["Total", `Your full ${plural} library`, "Across all your folders", items],
        ["New", "Added this week", "Fresh from your latest library scan", count((x) => now - addedAt(x) < 7 * DAY && addedAt(x))],
        ["This month", "Added in the last 30 days", "Newest arrivals first", count((x) => now - addedAt(x) < 30 * DAY && addedAt(x))],
        ["Rated 8+", "Top rated in your library", "Ranked by TMDB score", count((x) => ratingOf(x) >= 8)],
        ["Rated 7+", "Well reviewed", "A safe pick for tonight", count((x) => ratingOf(x) >= 7)],
        ["This year", "Released this year", "The most recent releases", count((x) => yearOf(x) === new Date().getFullYear())],
        ["Last 5 years", "Recent releases", "Released in the last five years", count((x) => yearOf(x) >= new Date().getFullYear() - 4)],
        ["Classics", "Released before 2000", "Older titles worth a revisit", count((x) => yearOf(x) && yearOf(x) < 2000)],
    ];
    const out = defs.filter((d) => d[3].length > 0).map(([unit, title, sub, list]) => ({ num: list.length, unit: unit.toUpperCase(), title, sub, art: art(list), cta: "Browse all", onAction: scrollToBrowse }));
    groups.slice(0, 4).forEach((g) => out.push({ num: g.items.length, unit: g.name.toUpperCase(), title: `${g.name} ${plural}`, sub: "Sorted by rating", art: art(g.items), cta: "Open collection", to: `/category/${encodeURIComponent(g.name)}` }));
    return out.slice(0, 12);
}

export default function BrowsePage({ label, plural, accent = "primary", items, loading, error, keyOf }) {
    const a = PB_ACCENTS[accent] ?? PB_ACCENTS.primary;
    const [activeGenre, setActiveGenre] = useState("All");
    const [sortBy, setSortBy] = useState("title"); // title | year | recent
    const [visibleCount, setVisibleCount] = useState(50);
    const sentinelRef = useRef(null);

    const groups = useMemo(() => buildGroups(items), [items]);
    const genres = useMemo(() => ["All", ...groups.map((g) => g.name).sort()], [groups]);

    const featured = useMemo(() => [...items].filter((x) => posterOf(x)).sort((x, y) => ratingOf(y) - ratingOf(x) || addedAt(y) - addedAt(x)).slice(0, 12), [items]);
    const recent = useMemo(() => [...items].sort((x, y) => addedAt(y) - addedAt(x)).slice(0, 14), [items]);
    const top = useMemo(() => [...items].filter((x) => ratingOf(x) > 0).sort((x, y) => ratingOf(y) - ratingOf(x)).slice(0, 14), [items]);
    const shelf = groups[0];
    const stats = useMemo(() => buildStats(items, plural.toLowerCase(), groups), [items, plural, groups]);

    const filtered = useMemo(() => {
        const list = activeGenre === "All" ? items : items.filter((m) => m.metadata?.genres?.includes(activeGenre));
        const sorted = [...list];
        if (sortBy === "title") sorted.sort((x, y) => (titleOf(x) || x.title || "").localeCompare(titleOf(y) || y.title || ""));
        else if (sortBy === "year") sorted.sort((x, y) => yearOf(y) - yearOf(x));
        else if (sortBy === "recent") sorted.sort((x, y) => addedAt(y) - addedAt(x));
        return sorted;
    }, [items, activeGenre, sortBy]);

    useEffect(() => setVisibleCount(50), [activeGenre, sortBy]);

    useEffect(() => {
        const el = sentinelRef.current;
        if (!el) return;
        const observer = new IntersectionObserver((entries) => entries[0].isIntersecting && setVisibleCount((p) => p + 50), { rootMargin: "300px" });
        observer.observe(el);
        return () => observer.disconnect();
    }, [filtered.length]);

    const visible = filtered.slice(0, visibleCount);

    if (loading) {
        return (
            <div className="space-y-6">
                <div className={`${HERO_SIZE} rounded-xl sm:rounded-2xl bg-base-300 animate-pulse`} />
                <div className="grid grid-cols-2 min-[480px]:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-7 2xl:grid-cols-8 gap-3">
                    {Array.from({ length: 14 }).map((_, i) => (
                        <div key={i} className="aspect-2/3 rounded-xl bg-base-300 animate-pulse" />
                    ))}
                </div>
            </div>
        );
    }
    if (error) return <p className="text-error py-8 text-sm">Failed to load {plural.toLowerCase()}: {error}</p>;

    return (
        <div className="space-y-6 sm:space-y-8">
            {items.length === 0 ? (
                <div className="py-20 text-center text-base-content/60 text-sm">No {plural.toLowerCase()} in your library yet</div>
            ) : (
                <>
                    <BrowseHeroBanner items={featured} accent={accent} kicker={`Featured ${label.toLowerCase()}`} />
                    <MediaRow title="Recently added" items={recent} />
                    <BrowseCollectionBanner groups={groups} accent={accent} label="Collection" unit={plural.toLowerCase()} />
                    <MediaRow title="Top rated" items={top} />
                    <BrowseInsightBanner stats={stats} accent={accent} />
                    {shelf && <MediaRow title={shelf.name} items={shelf.items.slice(0, 14)} />}

                    {/* ── Browse all ── */}
                    <section id="browse-all" className="space-y-4 scroll-mt-20">
                        <div className="flex items-center gap-3">
                            <h2 className="text-base sm:text-lg font-semibold text-base-content">Browse all</h2>
                            <span className="text-xs text-base-content/90 bg-base-300 px-2 py-0.5 rounded-full font-medium">{filtered.length}</span>
                        </div>
                        <div className="flex items-center gap-2 sm:gap-3">
                            {genres.length > 1 && (
                                <div className="flex-1 min-w-0 bg-base-200 border border-base-300 rounded-lg p-1 flex gap-1 overflow-x-auto [&::-webkit-scrollbar]:hidden" style={{ scrollbarWidth: "none" }}>
                                    {genres.map((g) => (
                                        <button
                                            key={g}
                                            onClick={() => setActiveGenre(g)}
                                            className={["shrink-0 px-4 py-1.5 rounded-md text-xs font-semibold transition-all duration-150 cursor-pointer whitespace-nowrap", activeGenre === g ? `${a.bg} ${a.bgC} shadow-sm` : "text-base-content/80 hover:text-base-content hover:bg-base-300"].join(" ")}>
                                            {g}
                                        </button>
                                    ))}
                                </div>
                            )}
                            <div className="dropdown dropdown-end shrink-0">
                                <label tabIndex={0} className="btn btn-sm h-11 min-h-0 rounded-lg bg-base-200 border border-base-300 hover:bg-base-300 text-base-content/90 gap-2 px-4">
                                    <SlidersHorizontal size={14} />
                                    <span className="text-xs font-medium capitalize hidden sm:inline">{sortBy}</span>
                                </label>
                                <ul tabIndex={0} className="dropdown-content menu z-20 mt-2 p-1.5 shadow-lg bg-base-200 border border-base-300 rounded-lg w-40">
                                    {[
                                        { key: "title", label: "Title (A–Z)" },
                                        { key: "year", label: "Year (Newest)" },
                                        { key: "recent", label: "Recently Added" },
                                    ].map((opt) => (
                                        <li key={opt.key}>
                                            <button onClick={() => document.activeElement.blur() || setSortBy(opt.key)} className={["text-xs rounded-md", sortBy === opt.key ? `${a.text} font-semibold` : "text-base-content/90"].join(" ")}>
                                                {opt.label}
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </div>

                        {filtered.length === 0 ? (
                            <div className="py-20 text-center text-base-content/60 text-sm">No {plural.toLowerCase()} in &ldquo;{activeGenre}&rdquo;</div>
                        ) : (
                            <>
                                <div className="grid grid-cols-2 min-[480px]:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-7 2xl:grid-cols-8 gap-x-3 gap-y-0 [&>*]:w-full!">
                                    {visible.map((item) => (
                                        <MediaCard key={keyOf(item)} item={item} />
                                    ))}
                                </div>
                                {visibleCount < filtered.length && (
                                    <div ref={sentinelRef} className="h-10 flex items-center justify-center">
                                        <div className="loading loading-spinner loading-xs text-base-content/20" />
                                    </div>
                                )}
                            </>
                        )}
                    </section>
                </>
            )}
        </div>
    );
}
