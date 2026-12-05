// web/src/Setup/SetupUI.jsx — shared building blocks for the Welcome / Introduction / Setup screens.
// Sizes follow the supplied designs (1280×800 frame): 46px controls, 13px labels, 12px helper text, 10–12px radii.
// Colours come from the app's daisyUI tokens so the FLUX identity (and the user's Logo) is reused, not re-drawn.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Info, X, BookOpen, ShieldCheck, KeyRound, HardDrive, Terminal, FileText, Download, Loader2 } from "lucide-react";
import Logo from "../Components/Layout/Logo";

export const cx = (...a) => a.filter(Boolean).join(" ");

/** Logo (the project's own component) + optional version chip. */
export function Brand({ version, className }) {
    return (
        <div className={cx("flex items-center gap-3", className)}>
            <Logo link={false} size="md" />
            {version && <span className="hidden rounded-md border border-base-content/15 px-2 py-0.5 font-mono text-[11px] text-base-content/60 min-[400px]:inline">v{version}</span>}
        </div>
    );
}

export function Badge({ kind = "recommended", children }) {
    const k = { required: "bg-error/15 text-error", recommended: "bg-success/15 text-success", muted: "bg-base-content/10 text-base-content/60", ok: "bg-success/15 text-success", warn: "bg-warning/15 text-warning", info: "bg-info/15 text-info" }[kind];
    return <span className={cx("inline-flex items-center whitespace-nowrap rounded-md px-2 py-[3px] text-[11px] font-semibold leading-none", k)}>{children}</span>;
}

/** (i) icon with a popover — hover, focus, click and Esc all work; never nested inside another <button>. */
export function InfoTip({ title, children, align = "left" }) {
    const [open, setOpen] = useState(false);
    const ref = useRef(null);
    useEffect(() => {
        if (!open) return;
        const h = (e) => (e.type === "keydown" ? e.key === "Escape" && setOpen(false) : !ref.current?.contains(e.target) && setOpen(false));
        document.addEventListener("mousedown", h);
        document.addEventListener("keydown", h);
        return () => (document.removeEventListener("mousedown", h), document.removeEventListener("keydown", h));
    }, [open]);
    return (
        <span ref={ref} className="relative inline-flex align-middle" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
            <button type="button" aria-label={`About: ${title}`} aria-expanded={open} onClick={() => setOpen((o) => !o)} onFocus={() => setOpen(true)} className="cursor-pointer rounded-full text-base-content/45 transition-colors hover:text-base-content focus-visible:text-base-content focus-visible:outline-none">
                <Info size={15} />
            </button>
            {open && (
                <span role="tooltip" className={cx("absolute top-6 z-40 w-64 max-w-[78vw] animate-[fluxPop_.14s_ease-out] rounded-xl border border-base-content/15 bg-base-200 p-3 text-left shadow-2xl", align === "right" ? "right-0" : "left-0")}>
                    <span className="block text-[13px] font-bold text-base-content">{title}</span>
                    <span className="mt-1 block text-[12.5px] font-normal leading-snug text-base-content/70">{children}</span>
                </span>
            )}
        </span>
    );
}

const BTN = {
    primary: "bg-primary text-primary-content shadow-[0_1px_0_0_rgb(255_255_255/.12)_inset] hover:brightness-110 hover:shadow-lg hover:shadow-primary/25 disabled:bg-base-content/10 disabled:text-base-content/30 disabled:shadow-none",
    ghost: "border border-base-content/15 bg-base-200 text-base-content hover:border-base-content/30 hover:bg-base-300 disabled:opacity-40",
    outline: "border border-primary/60 text-primary hover:bg-primary/10 hover:border-primary disabled:opacity-40",
};
/** Every button: pointer cursor, 150ms transitions, lift on hover, press on click, visible keyboard focus, busy state. */
export function Button({ variant = "primary", size = "md", busy, className, children, disabled, ...p }) {
    return (
        <button
            type="button"
            {...p}
            disabled={disabled || busy}
            className={cx(
                "group/btn inline-flex cursor-pointer select-none items-center justify-center gap-2 whitespace-nowrap rounded-[10px] font-semibold",
                "transition-all duration-150 ease-out motion-safe:hover:-translate-y-px motion-safe:active:translate-y-0 motion-safe:active:scale-[.98]",
                "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:transform-none",
                size === "md" ? "h-[46px] px-6 text-[14px]" : "h-9 px-4 text-[13px]",
                BTN[variant],
                className,
            )}
        >
            {busy && <Loader2 size={15} className="animate-spin" />}
            {children}
        </button>
    );
}
/** Arrow that nudges forward when the parent Button is hovered. */
export const Nudge = ({ children }) => <span className="inline-flex transition-transform duration-150 group-hover/btn:translate-x-0.5">{children}</span>;

export function Field({ label, badge, tip, hint, error, children, className, htmlFor }) {
    return (
        <div className={cx("min-w-0", className)}>
            <label htmlFor={htmlFor} className="mb-2 flex min-h-[18px] items-center gap-2 text-[13px] font-semibold text-base-content">
                <span>{label}</span>
                {badge && <Badge kind={badge === "Required" ? "required" : "recommended"}>{badge}</Badge>}
                {tip && <InfoTip title={tip.title}>{tip.body}</InfoTip>}
            </label>
            {children}
            {error ? (
                <p className="mt-2 text-[12px] leading-snug text-error" role="alert">
                    {error}
                </p>
            ) : hint ? (
                <p className="mt-2 text-[12px] leading-snug text-base-content/50">{hint}</p>
            ) : null}
        </div>
    );
}
export const inputCls = (err) =>
    cx(
        "h-[46px] w-full min-w-0 rounded-[10px] border bg-base-100 px-4 text-[14px] text-base-content outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-base-content/35",
        "hover:border-base-content/25 focus:border-primary/70 focus:shadow-[0_0_0_3px] focus:shadow-primary/15",
        err ? "border-error/70" : "border-base-content/12",
    );

/** Six single-digit boxes; they shrink with the screen (never overflow a 320px phone). */
export function PinInput({ value, onChange, label, autoFocus, error, id }) {
    const refs = useRef([]);
    const digits = Array.from({ length: 6 }, (_, i) => value[i] || "");
    const set = (i, d) => {
        const next = digits.slice();
        next[i] = d;
        onChange(next.join("").slice(0, 6));
    };
    return (
        <div role="group" aria-label={label} id={id} className="grid max-w-[420px] grid-cols-6 gap-2 sm:gap-3">
            {digits.map((d, i) => (
                <input
                    key={i}
                    ref={(el) => (refs.current[i] = el)}
                    autoFocus={autoFocus && i === 0}
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={1}
                    value={d ? "•" : ""}
                    aria-label={`${label} digit ${i + 1}`}
                    onChange={() => {}}
                    onKeyDown={(e) => {
                        if (/^\d$/.test(e.key)) {
                            e.preventDefault();
                            set(i, e.key);
                            refs.current[Math.min(5, i + 1)]?.focus();
                        } else if (e.key === "Backspace") {
                            e.preventDefault();
                            if (digits[i]) set(i, "");
                            else if (i > 0) (set(i - 1, ""), refs.current[i - 1]?.focus());
                        } else if (e.key === "ArrowLeft") refs.current[Math.max(0, i - 1)]?.focus();
                        else if (e.key === "ArrowRight") refs.current[Math.min(5, i + 1)]?.focus();
                    }}
                    onPaste={(e) => {
                        e.preventDefault();
                        const t = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
                        if (t) {
                            onChange(t);
                            refs.current[Math.min(5, t.length)]?.focus();
                        }
                    }}
                    className={cx(
                        "aspect-[5/6] w-full min-w-0 rounded-xl border bg-base-100 text-center text-[22px] text-base-content outline-none transition-[border-color,box-shadow] duration-150",
                        "hover:border-base-content/25 focus:border-primary/70 focus:shadow-[0_0_0_3px] focus:shadow-primary/15",
                        error ? "border-error/70" : d ? "border-base-content/25" : "border-base-content/12",
                    )}
                />
            ))}
        </div>
    );
}

export function strength(pw) {
    let s = 0;
    if (pw.length >= 10) s++;
    if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
    if (/\d/.test(pw)) s++;
    if (/[^A-Za-z0-9]/.test(pw) || pw.length >= 16) s++;
    const text = !pw ? "Use at least 10 characters with letters and numbers." : s <= 1 ? "Weak. Make it longer and mix letters and numbers." : s === 2 ? "Fair. Add upper-case letters or a symbol." : s === 3 ? "Strong. Add one more symbol for maximum." : "Excellent.";
    return { score: s, text };
}
export function StrengthBars({ pw }) {
    const { score, text } = strength(pw);
    return (
        <div className="mt-2.5">
            <div className="flex gap-1.5">
                {[0, 1, 2, 3].map((i) => (
                    <span key={i} className={cx("h-1 flex-1 rounded-full transition-colors duration-200", i < score ? (score <= 1 ? "bg-error" : score === 2 ? "bg-warning" : "bg-success") : "bg-base-content/10")} />
                ))}
            </div>
            <p className="mt-2 text-[12px] text-base-content/55">{text}</p>
        </div>
    );
}

export function Notice({ tone = "info", children, className }) {
    const t = { info: "bg-info/10 [&_svg]:text-info", error: "bg-error/10 [&_svg]:text-error", success: "bg-success/10 [&_svg]:text-success", warn: "bg-warning/10 [&_svg]:text-warning" }[tone];
    return (
        <div className={cx("flex items-start gap-3 rounded-xl px-4 py-3 text-[13px] leading-snug text-base-content", t, className)} role={tone === "error" ? "alert" : undefined}>
            <Info size={16} className="mt-0.5 shrink-0" />
            <div className="min-w-0">{children}</div>
        </div>
    );
}

/** Scale a fixed-size artwork down to whatever space it is given (never up, never overflowing). */
export function FitBox({ baseW, baseH, children, className }) {
    const outer = useRef(null);
    const [s, setS] = useState(1);
    useLayoutEffect(() => {
        const el = outer.current;
        if (!el) return;
        const fit = () => setS(Math.max(0.35, Math.min(1, el.clientWidth / baseW, el.clientHeight / baseH)));
        fit();
        const ro = new ResizeObserver(fit);
        ro.observe(el);
        return () => ro.disconnect();
    }, [baseW, baseH]);
    return (
        <div ref={outer} className={cx("flex min-h-0 min-w-0 items-center justify-end overflow-visible", className)}>
            <div style={{ width: baseW * s, height: baseH * s }} className="shrink-0">
                <div style={{ width: baseW, height: baseH, transform: `scale(${s})`, transformOrigin: "top left" }} className="relative">
                    {children}
                </div>
            </div>
        </div>
    );
}

function DialogShell({ title, icon: I, onClose, children }) {
    useEffect(() => {
        const h = (e) => e.key === "Escape" && onClose();
        document.addEventListener("keydown", h);
        return () => document.removeEventListener("keydown", h);
    }, [onClose]);
    return (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
            <div role="dialog" aria-modal="true" aria-label={title} className="max-h-[92dvh] w-full max-w-xl animate-[fluxPop_.16s_ease-out] overflow-y-auto rounded-t-2xl border border-base-content/12 bg-base-200 p-5 shadow-2xl sm:rounded-2xl sm:p-6">
                <div className="mb-5 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-[17px] font-bold">
                        <I size={18} className="text-primary" /> {title}
                    </div>
                    <button onClick={onClose} aria-label="Close" className="cursor-pointer rounded-lg p-1.5 text-base-content/60 transition-colors hover:bg-base-300 hover:text-base-content">
                        <X size={18} />
                    </button>
                </div>
                {children}
            </div>
        </div>
    );
}
const Item = ({ icon: I, title, children }) => (
    <div className="flex gap-3">
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-base-300 text-primary">
            <I size={17} />
        </div>
        <div className="min-w-0">
            <p className="text-sm font-bold">{title}</p>
            <p className="mt-1 text-[13px] leading-relaxed text-base-content/65">{children}</p>
        </div>
    </div>
);

/** The "Documentation" link. */
export function DocsModal({ onClose }) {
    return (
        <DialogShell title="FLUX documentation" icon={BookOpen} onClose={onClose}>
            <div className="space-y-5">
                <Item icon={HardDrive} title="What setup does">Six short steps create your administrator, protect credentials with a Configuration PIN and (optionally) connect email and metadata providers. FLUX creates its own database and folders — there is nothing to install by hand. Nothing is stored until you press Finish Installation.</Item>
                <Item icon={Terminal} title="Settings you already have in .env">FLUX detects variables such as TMDB_API_KEY, RESEND_API_KEY or GOOGLE_CLIENT_ID automatically and moves them into encrypted storage when you finish. Your .env file is never edited or deleted.</Item>
                <Item icon={KeyRound} title="Back up two things">Your Configuration PIN, and the master key file (server/secrets/config-master.key, or the FLUX_MASTER_KEY variable). Without the key file stored credentials cannot be decrypted. In Docker / CasaOS mount server/secrets as a volume.</Item>
                <Item icon={ShieldCheck} title="Forgot the PIN?">There is no web reset. On the server run <code className="rounded bg-base-300 px-1.5 py-0.5 text-[12px]">node scripts/configAdmin.js reset-pin</code>, then set a new PIN in Settings → Security.</Item>
            </div>
        </DialogShell>
    );
}

/** "I'd rather configure it by hand" — download .env.example + the short guide. */
export function ManualSetupModal({ onClose }) {
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState("");
    const download = async () => {
        setBusy(true);
        setErr("");
        try {
            const { getApiBase } = await import("../Api/connection");
            const res = await fetch(`${getApiBase()}/api/setup/env-example`);
            if (!res.ok) throw new Error("The server could not create the file.");
            const url = URL.createObjectURL(await res.blob());
            Object.assign(document.createElement("a"), { href: url, download: ".env.example" }).click();
            URL.revokeObjectURL(url);
        } catch (e) {
            setErr(e.message);
        } finally {
            setBusy(false);
        }
    };
    const Code = ({ children }) => <code className="block overflow-x-auto rounded-lg bg-base-300 px-3 py-2 font-mono text-[12px] text-base-content/80">{children}</code>;
    return (
        <DialogShell title="Set up with a .env file" icon={FileText} onClose={onClose}>
            <p className="text-[13px] leading-relaxed text-base-content/70">Prefer files to forms? Use the template below. It lists every variable FLUX understands with no values. You can still run the wizard afterwards — anything in your .env is detected automatically.</p>
            <ol className="mt-5 space-y-4 text-[13px] text-base-content/80">
                <li>
                    <b>1. Download the template</b> and save it as <span className="font-mono">server/.env</span>
                    <div className="mt-2">
                        <Button variant="outline" size="sm" busy={busy} onClick={download}>
                            <Download size={14} /> Download .env.example
                        </Button>
                        {err && <span className="ml-3 text-error">{err}</span>}
                    </div>
                </li>
                <li>
                    <b>2. Fill in only what you need.</b> Everything is optional except a long random <span className="font-mono">JWT_SECRET</span>:
                    <Code>node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"</Code>
                </li>
                <li>
                    <b>3. Start FLUX.</b> It creates its database, folders and encryption key by itself on the first start:
                    <Code>cd server &amp;&amp; npm install &amp;&amp; npm run dev</Code>
                </li>
                <li>
                    <b>Something missing?</b> This lists which variables FLUX can see (names and status only):
                    <Code>node scripts/configAdmin.js env</Code>
                </li>
            </ol>
            <p className="mt-5 text-[12px] text-base-content/50">The full guide is in server/ENV-SETUP-GUIDE.md.</p>
        </DialogShell>
    );
}

/** Keyframes used by the setup + settings screens (kept here so no global stylesheet has to change). */
export const FluxStyles = () => (
    <style>{`
@keyframes fluxPop{from{opacity:0;transform:translateY(6px) scale(.985)}to{opacity:1;transform:none}}
@keyframes fluxRise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes fluxFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}
.flux-rise{animation:fluxRise .35s ease-out both}
.flux-float{animation:fluxFloat 6s ease-in-out infinite}
@media (prefers-reduced-motion:reduce){.flux-rise,.flux-float{animation:none!important}}
`}</style>
);
