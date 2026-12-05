import React from "react";
import { Link } from "react-router";

/*
 * FLUX brand marks. All colours come from DaisyUI tokens, so every theme
 * (cinema, amoled, slate, light-studio...) recolours the logo automatically.
 *
 *   <Logo />                        icon + wordmark (use everywhere there is room)
 *   <Logo variant="icon" />         icon only (tight spots: mobile navbar, avatars, loaders)
 *   <Logo variant="wordmark" />     wordmark only
 *   <Logo variant="auto" />         icon below md, full lockup from md up
 *   <Logo size="lg" />              big lockup with the "SELF-HOSTED MEDIA" tagline (footer, auth pages)
 *   <Logo tagline={false} />        force the tagline off / <Logo tagline /> force it on
 *   <Logo size="xl" />              biggest lockup (auth pages, splash)
 *   <Logo link={false} />           no router link (modals, footers, previews)
 *
 * Named exports LogoIcon / LogoWordmark are the raw SVGs when you need to
 * size them yourself with className.
 *
 * Favicon: importing this file starts a small watcher that redraws the browser
 * tab icon (icon only, never the wordmark) in the active theme's primary
 * colour every time the theme changes. Nothing else to mount.
 */

// Geometry on a 16-unit module. Cap height 80, stroke 16, all cuts 45deg.
const TILE =
    "M16 0H104Q120 0 120 16V104Q120 120 104 120H16Q0 120 0 104V16Q0 0 16 0Z";
// One closed outline: stem + top arm + play arm merged, so translucent fills never show a seam.
const F_PATH = "M0 0H64L48 16H16V29.78L48 44L16 58.22V64L0 80Z";
const L_BODY = "M0 0H16V64H64L48 80H0Z";
const U_BODY = "M0 0H16V64H48V0H64V64L48 80H16L0 64Z";
const X_BODY = "M0 0H19L32 24L45 0H64L41 40L64 80H45L32 56L19 80H0L23 40Z";

/* ---------- theme-aware favicon (icon only) ---------- */

const FAV_SIZE = 64;
const FALLBACK_PRIMARY = "rgb(222, 29, 63)";
const FALLBACK_CONTENT = "rgb(255, 255, 255)";

// Turn any CSS colour (oklch, hex, color-mix...) into plain rgb() via a 1px canvas.
const toRgb = (cssColor, fallback) => {
    try {
        const c = document.createElement("canvas");
        c.width = c.height = 1;
        const x = c.getContext("2d", { willReadFrequently: true });
        x.fillStyle = "#000";
        x.fillStyle = cssColor || fallback;
        x.fillRect(0, 0, 1, 1);
        const [r, g, b] = x.getImageData(0, 0, 1, 1).data;
        return `rgb(${r}, ${g}, ${b})`;
    } catch {
        return fallback;
    }
};

const drawFavicon = (bg, fg) => {
    const c = document.createElement("canvas");
    c.width = c.height = FAV_SIZE;
    const x = c.getContext("2d");
    x.scale(FAV_SIZE / 120, FAV_SIZE / 120);
    x.fillStyle = bg;
    x.fill(new Path2D(TILE));
    // glyph is drawn larger than in the app icon so it stays readable at 16px
    x.translate(24, 12);
    x.scale(1.2, 1.2);
    x.fillStyle = fg;
    x.fill(new Path2D(F_PATH));
    return c.toDataURL("image/png");
};

let lastFaviconKey = "";

const applyFavicon = () => {
    const host = document.querySelector("[data-theme]") || document.documentElement;
    const css = getComputedStyle(host);
    const bg = toRgb(css.getPropertyValue("--color-primary").trim(), FALLBACK_PRIMARY);
    const fg = toRgb(
        css.getPropertyValue("--color-primary-content").trim(),
        FALLBACK_CONTENT,
    );
    const key = `${bg}|${fg}`;
    if (key === lastFaviconKey) return;
    lastFaviconKey = key;

    // drop static icon links (logo.svg etc.) so the browser uses ours
    document
        .querySelectorAll('link[rel~="icon"]:not([data-flux-favicon])')
        .forEach((el) => el.remove());

    let link = document.querySelector("link[data-flux-favicon]");
    if (!link) {
        link = document.createElement("link");
        link.rel = "icon";
        link.type = "image/png";
        link.setAttribute("sizes", `${FAV_SIZE}x${FAV_SIZE}`);
        link.setAttribute("data-flux-favicon", "");
        document.head.appendChild(link);
    }
    link.href = drawFavicon(bg, fg);
};

const startThemeFavicon = () => {
    if (typeof document === "undefined" || window.__fluxFaviconOn) return;
    window.__fluxFaviconOn = true;

    const run = () => requestAnimationFrame(applyFavicon);
    run();
    setTimeout(run, 400); // CSS / theme may land a moment after first paint
    window.addEventListener("load", run);

    const observer = new MutationObserver(run);
    const opts = {
        attributes: true,
        attributeFilter: ["data-theme", "class", "style"],
    };
    observer.observe(document.documentElement, opts);
    if (document.body) observer.observe(document.body, opts);
};

startThemeFavicon();

// glyph < 1 shrinks the F inside the tile (tile size stays the same).
// The collapsed sidebar uses it so the F matches the 18px nav icons.
export const LogoIcon = ({ className = "h-9 w-9", glyph = 1 }) => {
    const w = 64 * glyph;
    const h = 80 * glyph;
    const tx = (120 - w) / 2 + 2 * glyph; // small optical nudge: F is heavier on the left
    const ty = (120 - h) / 2;
    return (
        <svg
            viewBox="0 0 120 120"
            className={`shrink-0 ${className}`}
            aria-hidden="true"
            focusable="false"
        >
            <path d={TILE} className="fill-primary" />
            <g
                transform={`translate(${tx} ${ty}) scale(${glyph})`}
                className="fill-primary-content"
            >
                <path d={F_PATH} />
            </g>
        </svg>
    );
};

// fillClass lets a caller recolour it (e.g. the footer watermark). If className sets its own
// width (w-full...), the default w-auto is dropped so the two never fight.
export const LogoWordmark = ({ className = "h-5", fillClass = "fill-primary" }) => (
    <svg
        viewBox="0 0 304 80"
        className={`shrink-0 ${fillClass} ${/(^|\s)w-/.test(className) ? "" : "w-auto"} ${className}`}
        aria-hidden="true"
        focusable="false"
    >
        <path d={F_PATH} />
        <path transform="translate(80 0)" d={L_BODY} />
        <path transform="translate(160 0)" d={U_BODY} />
        <path transform="translate(240 0)" d={X_BODY} />
    </svg>
);

// One font-size per tier; everything inside is in em, so the lockup keeps the
// same proportions at every breakpoint:
//   wordmark height = 1em    (its cap height)
//   icon tile       = 1.5em  (the F inside the tile is exactly as tall as the wordmark)
//   gap             = 0.5em
// `solo` is the icon-only size: identical to the lockup's icon, so switching
// between icon and full logo never makes the icon jump.
const SIZES = {
    // side: dashboard sidebar. 36px tile = the 36px collapsed route tile (h-9 w-9).
    // glyph 0.75 -> the F is 18px tall = the 18px route icon, half the tile like the route icons.
    // Expanded lockup: wordmark 24px, same 36px icon, so nothing jumps when the sidebar toggles.
    side: { text: "text-[24px]", solo: "h-9 w-9", glyph: 0.75 },
    // nav: sidebar. 27px tile -> the F inside is 18px tall, same as the 18px sidebar icons
    nav: { text: "text-[18px]", solo: "h-[27px] w-[27px]" },
    sm: { text: "text-[16px]", solo: "h-6 w-6" },
    md: {
        text: "text-[20px] md:text-[22px]",
        solo: "h-[30px] w-[30px] md:h-[33px] md:w-[33px]",
    },
    lg: { text: "text-[32px]", solo: "h-12 w-12", tag: true },
    xl: { text: "text-[40px]", solo: "h-[60px] w-[60px]", tag: true }, // auth pages / splash
};

const Lockup = ({ tagline, glyph, className = "" }) => (
    <span className={`flex items-center gap-[0.5em] ${className}`}>
        {/* With the tagline the text block is 1em (wordmark) + 0.3em (gap) + 0.34em (tagline) = 1.64em tall.
            The icon is exactly that tall, so its top and bottom edges line up with the text. */}
        <LogoIcon
            className={tagline ? "h-[1.64em] w-[1.64em]" : "h-[1.5em] w-[1.5em]"}
            glyph={glyph}
        />
        <span className="flex flex-col gap-[0.3em]">
            <LogoWordmark className="h-[1em]" />
            {/* wordmark is 3.8em wide; 17 mono chars at 0.34em + 0.06em tracking = 3.8em, so both lines are the same width */}
            {tagline && (
                <span className="whitespace-nowrap font-mono text-[0.34em] leading-none tracking-[0.06em] text-base-content/80">
                    SELF-HOSTED MEDIA
                </span>
            )}
        </span>
    </span>
);

const Logo = ({
    variant = "full", // full | icon | wordmark | auto
    size = "md", // side | nav | sm | md | lg | xl
    to = "/",
    link = true,
    tagline, // undefined = on for lg / xl (footer, auth, splash), off for navbar sizes (nav, sm, md, side)
    className = "",
}) => {
    const s = SIZES[size] ?? SIZES.md;
    const showTag = tagline ?? s.tag ?? false;

    let content;
    if (variant === "icon") {
        content = <LogoIcon className={s.solo} glyph={s.glyph} />;
    } else if (variant === "wordmark") {
        content = <LogoWordmark className="h-[1em]" />;
    } else if (variant === "auto") {
        content = (
            <>
                <LogoIcon className={`md:hidden ${s.solo}`} />
                <Lockup tagline={showTag} glyph={s.glyph} className="hidden md:flex" />
            </>
        );
    } else {
        content = <Lockup tagline={showTag} glyph={s.glyph} />;
    }

    const cls = `inline-flex items-center leading-none ${s.text} ${className}`;

    if (!link) {
        return (
            <span role="img" aria-label="FLUX" className={cls}>
                {content}
            </span>
        );
    }

    return (
        <Link to={to} aria-label="FLUX home" className={cls}>
            {content}
        </Link>
    );
};

export default Logo;
