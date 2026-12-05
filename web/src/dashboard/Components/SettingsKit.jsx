// web/src/Dashboard/Components/SettingsKit.jsx
// Building blocks + hooks for DashSettings: cards, chips, generic fields driven by the server's setting metadata,
// the Configuration-PIN confirmation modal (design 4.11), toasts, and the per-section load/draft/save hook.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { X, Trash2, Lock, AlertTriangle, CheckCircle2, XCircle, Loader2, KeyRound, ChevronDown } from "lucide-react";
import { settingsApi, getUnlock } from "../Api/settingsApi";

export const cx = (...a) => a.filter(Boolean).join(" ");

// ─── tiny presentational pieces ──────────────────────────────────────────────
const TONES = {
    ok: "bg-success/15 text-success",
    warn: "bg-warning/15 text-warning",
    err: "bg-error/15 text-error",
    info: "bg-info/15 text-info",
    muted: "bg-base-content/10 text-base-content/60",
    red: "bg-primary/15 text-primary",
};
export function Chip({ tone = "muted", dot = true, children, className }) {
    return (
        <span className={cx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-[3px] text-[10.5px] font-semibold leading-none", TONES[tone], className)}>
            {dot && <span className="h-[5px] w-[5px] rounded-full bg-current" />}
            {children}
        </span>
    );
}
export const ApplyChip = ({ item }) =>
    item?.locked && item.source === "env" ? <Chip tone="info">Managed by Environment</Chip> : item?.apply === "restart" || item?.policy === "env-first" ? <Chip tone="warn">Restart required</Chip> : <Chip tone="ok">Applies immediately</Chip>;

export function Card({ title, desc, right, children, className, footer }) {
    return (
        <section className={cx("min-w-0 rounded-xl border border-base-content/8 bg-base-200", className)}>
            {(title || right) && (
                <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 pt-4">
                    <div className="min-w-0">
                        <h3 className="text-[15.5px] font-bold leading-snug">{title}</h3>
                        {desc && <p className="mt-0.5 text-[13px] leading-snug text-base-content/55">{desc}</p>}
                    </div>
                    {right}
                </header>
            )}
            <div className="px-5 py-4">{children}</div>
            {footer && <footer className="border-t border-base-content/8 px-5 py-3.5">{footer}</footer>}
        </section>
    );
}
export const Row = ({ label, children, sub }) => (
    <div className="flex items-center justify-between gap-4 border-b border-base-content/6 py-2.5 last:border-0">
        <div className="min-w-0">
            <span className="text-[13px] text-base-content/65">{label}</span>
            {sub && <p className="text-xs text-base-content/45">{sub}</p>}
        </div>
        <div className="min-w-0 text-right text-[13px] font-semibold">{children}</div>
    </div>
);
export function Btn({ kind = "ghost", icon: I, busy, className, children, ...p }) {
    const k = {
        primary: "bg-primary text-primary-content hover:brightness-110 hover:shadow-md hover:shadow-primary/25",
        ghost: "border border-base-content/12 bg-base-100 hover:border-base-content/25 hover:bg-base-300",
        outline: "border border-primary/55 text-primary hover:border-primary hover:bg-primary/10",
        danger: "border border-error/45 text-error hover:border-error hover:bg-error/10",
        dangerSolid: "bg-error text-error-content hover:brightness-110",
    }[kind];
    return (
        <button
            type="button"
            {...p}
            disabled={p.disabled || busy}
            className={cx(
                "inline-flex h-9 cursor-pointer select-none items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-[13px] font-semibold",
                "transition-all duration-150 ease-out motion-safe:hover:-translate-y-px motion-safe:active:translate-y-0 motion-safe:active:scale-[.98]",
                "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-45 disabled:transform-none disabled:shadow-none",
                k,
                className,
            )}
        >
            {busy ? <Loader2 size={14} className="animate-spin" /> : I ? <I size={14} /> : null}
            {children}
        </button>
    );
}
export function Toggle({ checked, onChange, disabled, label }) {
    return (
        <button type="button" role="switch" aria-checked={!!checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)} className={cx("relative h-6 w-11 shrink-0 cursor-pointer rounded-full transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40", checked ? "bg-primary" : "bg-base-content/20 hover:bg-base-content/30")}>
            <span className={cx("absolute top-[3px] h-[18px] w-[18px] rounded-full bg-white shadow transition-all duration-200", checked ? "left-[23px]" : "left-[3px]")} />
        </button>
    );
}
export const ToggleRow = ({ title, desc, checked, onChange, disabled, note }) => (
    <div className="flex items-center justify-between gap-5 border-b border-base-content/6 py-3 last:border-0">
        <div className="min-w-0">
            <p className="text-[14px] font-semibold leading-snug">{title}</p>
            <p className="text-[12.5px] leading-snug text-base-content/55">{note || desc}</p>
        </div>
        <Toggle checked={checked} onChange={onChange} disabled={disabled} label={title} />
    </div>
);
export function Collapsible({ title, desc, children, open: o = false }) {
    const [open, setOpen] = useState(o);
    return (
        <section className="min-w-0 rounded-xl border border-base-content/8 bg-base-200">
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full cursor-pointer items-center justify-between gap-4 rounded-xl px-5 py-4 text-left transition-colors hover:bg-base-300/40">
                <div className="min-w-0">
                    <h3 className="text-[15.5px] font-bold leading-snug">{title}</h3>
                    {desc && <p className="text-[13px] text-base-content/55">{desc}</p>}
                </div>
                <ChevronDown size={17} className={cx("shrink-0 text-base-content/50 transition-transform duration-200", open && "rotate-180")} />
            </button>
            {open && <div className="flux-rise border-t border-base-content/8 px-5 py-4">{children}</div>}
        </section>
    );
}
export const SectionTitle = ({ icon: I, title, desc, right }) => (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-base-200 text-primary">
                <I size={18} />
            </span>
            <div className="min-w-0">
                <h2 className="text-[19px] font-bold leading-tight">{title}</h2>
                <p className="text-[13px] text-base-content/55">{desc}</p>
            </div>
        </div>
        {right}
    </div>
);
export const Banner = ({ tone = "warn", title, children, action }) => (
    <div className={cx("mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3", tone === "warn" ? "border-warning/30 bg-warning/10" : tone === "err" ? "border-error/30 bg-error/10" : "border-info/30 bg-info/10")}>
        <div className="flex items-center gap-3">
            <AlertTriangle size={18} className={tone === "warn" ? "text-warning" : tone === "err" ? "text-error" : "text-info"} />
            <div>
                <p className={cx("text-[13px] font-bold", tone === "warn" && "text-warning")}>{title}</p>
                <p className="text-[13px] text-base-content/70">{children}</p>
            </div>
        </div>
        {action}
    </div>
);
export const Skeleton = ({ h = 160 }) => <div className="animate-pulse rounded-2xl bg-base-200" style={{ height: h }} />;

// ─── toasts ──────────────────────────────────────────────────────────────────
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastHost({ children }) {
    const [list, setList] = useState([]);
    const push = useCallback((msg, tone = "ok") => {
        const id = Math.random().toString(36).slice(2);
        setList((l) => [...l, { id, msg, tone }]);
        setTimeout(() => setList((l) => l.filter((x) => x.id !== id)), tone === "err" ? 7000 : 3800);
    }, []);
    return (
        <ToastCtx.Provider value={push}>
            {children}
            <div className="pointer-events-none fixed bottom-6 right-6 z-[70] flex w-[360px] max-w-[90vw] flex-col gap-2" role="status" aria-live="polite">
                {list.map((t) => (
                    <div key={t.id} className={cx("pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-2xl", t.tone === "err" ? "border-error/40 bg-base-300" : "border-success/30 bg-base-300")}>
                        {t.tone === "err" ? <XCircle size={18} className="mt-0.5 shrink-0 text-error" /> : <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-success" />}
                        <span>{t.msg}</span>
                    </div>
                ))}
            </div>
        </ToastCtx.Provider>
    );
}

// ─── PIN confirmation (design 4.11) ──────────────────────────────────────────
const PinCtx = createContext(null);
export const usePin = () => useContext(PinCtx);
const isPinCode = (e) => ["PIN_REQUIRED", "PIN_INVALID", "PIN_NOT_SET"].includes(e?.apiCode);

export function PinProvider({ children }) {
    const [req, setReq] = useState(null);
    /** ask({title, description, bullets, confirmLabel, danger, always}) → resolves when the PIN is verified, rejects on cancel. */
    const ask = useCallback((ui = {}) => {
        if (!ui.always && getUnlock()) return Promise.resolve();
        return new Promise((resolve, reject) => setReq({ ui, resolve, reject }));
    }, []);
    /** run(): retried once after a PIN prompt if the server asks for it. */
    const guarded = useCallback(
        async (run, ui) => {
            try {
                return await run();
            } catch (e) {
                if (!isPinCode(e)) throw e;
                await ask({ ...ui, always: true, createPin: e.apiCode === "PIN_NOT_SET" });
                return run();
            }
        },
        [ask],
    );
    return (
        <PinCtx.Provider value={{ ask, guarded }}>
            {children}
            {req && (
                <PinModal
                    ui={req.ui}
                    onCancel={() => (req.reject(Object.assign(new Error("cancelled"), { cancelled: true })), setReq(null))}
                    onDone={() => (req.resolve(), setReq(null))}
                />
            )}
        </PinCtx.Provider>
    );
}

export function Modal({ children, onClose, label }) {
    useEffect(() => {
        const h = (e) => e.key === "Escape" && onClose?.();
        document.addEventListener("keydown", h);
        const prev = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => (document.removeEventListener("keydown", h), (document.body.style.overflow = prev));
    }, [onClose]);
    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
            <div role="dialog" aria-modal="true" aria-label={label} className="max-h-[90dvh] w-full max-w-[520px] animate-[fluxPop_.16s_ease-out] overflow-y-auto rounded-2xl border border-base-content/12 bg-base-200 p-5 shadow-2xl sm:p-6">
                {children}
            </div>
        </div>
    );
}

function PinModal({ ui, onCancel, onDone }) {
    const [pin, setPin] = useState("");
    const [pw, setPw] = useState("");
    const [pin2, setPin2] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const unlocked = !!getUnlock() && !ui.createPin && !ui.always;
    const create = !!ui.createPin;
    const danger = ui.danger;
    const submit = async (e) => {
        e?.preventDefault();
        setBusy(true);
        setError("");
        try {
            if (create) {
                if (pin !== pin2) throw new Error("The PINs do not match");
                await settingsApi.setupPin(pw, pin);
                await settingsApi.verifyPin(pin);
            } else if (!getUnlock() || ui.always) await settingsApi.verifyPin(pin);
            onDone();
        } catch (err) {
            setError(err.apiCode === "PIN_INVALID" ? `Incorrect PIN.${err.response?.data?.attemptsLeft != null ? ` ${err.response.data.attemptsLeft} attempt(s) left.` : ""}` : err.message);
        } finally {
            setBusy(false);
        }
    };
    const inputCls = "w-full rounded-lg border border-base-content/12 bg-base-100 px-4 py-3 text-[15px] outline-none focus:border-primary/70";
    return (
        <Modal onClose={onCancel} label={ui.title || "Confirm sensitive change"}>
            <form onSubmit={submit}>
                <div className="flex items-start gap-3">
                    <span className={cx("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", danger ? "bg-error/15 text-error" : "bg-primary/15 text-primary")}>{danger ? <Trash2 size={19} /> : <Lock size={19} />}</span>
                    <div className="flex-1">
                        <h2 className="text-xl font-bold">{create ? "Create a Configuration PIN" : ui.title || "Confirm sensitive change"}</h2>
                        <p className="text-sm text-base-content/60">{danger ? "This cannot be undone." : create ? "Required before sensitive credentials can change." : "Your Configuration PIN is required."}</p>
                    </div>
                    <button type="button" onClick={onCancel} aria-label="Close" className="rounded-lg p-1.5 text-base-content/55 hover:bg-base-300">
                        <X size={18} />
                    </button>
                </div>
                {ui.description && <p className="mt-5 text-[15px] text-base-content/80">{ui.description}</p>}
                {ui.bullets?.length > 0 && (
                    <ul className="mt-3 list-disc space-y-1.5 pl-6 text-[15px] text-base-content/80">
                        {ui.bullets.map((b) => (
                            <li key={b}>{b}</li>
                        ))}
                    </ul>
                )}
                {create ? (
                    <div className="mt-5 space-y-4">
                        <label className="block text-sm font-semibold">
                            Your account password
                            <input type="password" autoComplete="current-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} className={cx(inputCls, "mt-2 font-normal")} />
                        </label>
                        <label className="block text-sm font-semibold">
                            New 6-digit PIN
                            <input inputMode="numeric" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} className={cx(inputCls, "mt-2 font-normal tracking-[0.4em]")} />
                        </label>
                        <label className="block text-sm font-semibold">
                            Confirm PIN
                            <input inputMode="numeric" maxLength={6} value={pin2} onChange={(e) => setPin2(e.target.value.replace(/\D/g, ""))} className={cx(inputCls, "mt-2 font-normal tracking-[0.4em]")} />
                        </label>
                    </div>
                ) : unlocked ? (
                    <p className="mt-5 rounded-lg bg-success/10 px-4 py-3 text-sm text-success">PIN confirmed a moment ago — you can continue.</p>
                ) : (
                    <label className="mt-5 block text-sm font-semibold">
                        Configuration PIN
                        <input type="password" inputMode="numeric" autoComplete="off" autoFocus maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} placeholder="Enter your PIN to confirm" className={cx(inputCls, "mt-2 font-normal")} />
                    </label>
                )}
                <p className="mt-2 text-xs text-base-content/50">Sensitive change. Your recent sign-in is confirmed.</p>
                {error && (
                    <p className="mt-3 text-sm text-error" role="alert">
                        {error}
                    </p>
                )}
                <div className="mt-6 flex justify-end gap-3">
                    <Btn onClick={onCancel}>Cancel</Btn>
                    <Btn type="submit" kind={danger ? "dangerSolid" : "primary"} busy={busy} disabled={!unlocked && !create && pin.length !== 6}>
                        {create ? "Create PIN and continue" : ui.confirmLabel || "Confirm"}
                    </Btn>
                </div>
            </form>
        </Modal>
    );
}

/** Plain yes/no confirmation (no PIN) — cache clearing, discarding edits. */
export function ConfirmDialog({ title, body, confirmLabel = "Confirm", danger, onConfirm, onCancel, busy }) {
    return (
        <Modal onClose={onCancel} label={title}>
            <div className="flex items-start gap-3">
                <span className={cx("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", danger ? "bg-error/15 text-error" : "bg-warning/15 text-warning")}>
                    <AlertTriangle size={19} />
                </span>
                <div>
                    <h2 className="text-xl font-bold">{title}</h2>
                    <p className="mt-2 text-[15px] text-base-content/75">{body}</p>
                </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
                <Btn onClick={onCancel}>Cancel</Btn>
                <Btn kind={danger ? "dangerSolid" : "primary"} busy={busy} onClick={onConfirm}>
                    {confirmLabel}
                </Btn>
            </div>
        </Modal>
    );
}

// ─── unsaved-changes bridge (the shell blocks tab switches / page unload while a section is dirty) ───
export const DirtyCtx = createContext(() => {});
export const useReportDirty = (isDirty) => {
    const report = useContext(DirtyCtx);
    useEffect(() => {
        report(isDirty);
        return () => report(false);
    }, [isDirty, report]);
};

// ─── per-section state ───────────────────────────────────────────────────────
export function useSection(category) {
    const toast = useToast();
    const pin = usePin();
    const [items, setItems] = useState(null);
    const [groups, setGroups] = useState({});
    const [draft, setDraft] = useState({});
    const [errors, setErrors] = useState({});
    const [saving, setSaving] = useState(false);
    const [loadError, setLoadError] = useState(null);
    const [restart, setRestart] = useState([]);

    const load = useCallback(async () => {
        try {
            const r = await settingsApi.settings(category);
            setItems(r.items);
            setGroups(r.groups || {});
            setRestart(r.restartRequired || []);
            setLoadError(null);
            return r;
        } catch (e) {
            setLoadError(e.message || "Could not load settings");
        }
    }, [category]);
    useEffect(() => {
        setItems(null);
        setDraft({});
        setErrors({});
        load();
    }, [load]);

    const byKey = useMemo(() => Object.fromEntries((items || []).map((i) => [i.key, i])), [items]);
    const item = (k) => byKey[k];
    const value = (k) => (k in draft ? draft[k] : byKey[k]?.value ?? "");
    const set = (k, v) =>
        setDraft((d) => {
            const orig = byKey[k]?.secret ? undefined : byKey[k]?.value ?? "";
            const next = { ...d };
            if (v === orig || (v === "" && byKey[k]?.secret)) delete next[k];
            else next[k] = v;
            return next;
        });
    const dirtyKeys = Object.keys(draft);
    useReportDirty(dirtyKeys.length > 0);
    const dirty = (keys) => (keys ? keys.some((k) => k in draft) : dirtyKeys.length > 0);
    const reset = (keys) => {
        setDraft((d) => (keys ? Object.fromEntries(Object.entries(d).filter(([k]) => !keys.includes(k))) : {}));
        setErrors({});
    };

    /** Save drafted keys (or an explicit override object). Retries once after a PIN prompt when the server asks. */
    const save = async (keys, override, ui) => {
        const changes = override || Object.fromEntries(Object.entries(draft).filter(([k]) => !keys || keys.includes(k)));
        if (!Object.keys(changes).length) return true;
        setSaving(true);
        setErrors({});
        try {
            const r = await pin.guarded(() => settingsApi.save(category, changes), ui || { title: "Confirm sensitive change", confirmLabel: "Save changes" });
            setItems(r.items || ((await load())?.items ?? items));
            setDraft((d) => Object.fromEntries(Object.entries(d).filter(([k]) => !(k in changes))));
            setRestart(r.restartRequired || []);
            window.dispatchEvent(new CustomEvent("flux:settings-changed"));
            toast("Settings saved");
            return true;
        } catch (e) {
            if (e.cancelled) return false;
            const f = e.response?.data?.fields;
            if (f) setErrors(f);
            toast(f ? "Some settings are not valid" : e.message, "err");
            return false;
        } finally {
            setSaving(false);
        }
    };
    return { items, groups, byKey, item, value, set, draft, dirty, dirtyKeys, reset, save, saving, errors, setErrors, loadError, load, restart };
}

// ─── generic fields bound to a section ───────────────────────────────────────
const inputBase = "h-11 w-full min-w-0 rounded-[10px] border bg-base-100 px-3.5 text-[14px] outline-none transition-[border-color,box-shadow] duration-150 hover:border-base-content/25 focus:border-primary/70 focus:shadow-[0_0_0_3px] focus:shadow-primary/15 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-base-content/10";
export function F({ s, k, label, hint, type, options, suffix, placeholder, mono, className, chip = true, textarea }) {
    const it = s.item(k);
    if (!it) return null;
    const v = s.value(k);
    const err = s.errors[k];
    const locked = !it.editable;
    const common = { id: "f-" + k, disabled: locked, value: v ?? "", "aria-invalid": !!err, "aria-describedby": err ? "e-" + k : undefined, className: cx(inputBase, err ? "border-error/70" : "border-base-content/10", mono && "font-mono") };
    let control;
    if (options) {
        const opts = options.some((o) => String(o.value) === String(v)) || v === "" ? options : [{ value: v, label: String(v) }, ...options];
        control = (
            <select {...common} onChange={(e) => s.set(k, e.target.value)}>
                {(v === "" || v == null) && <option value="">{placeholder || "Default"}</option>}
                {opts.map((o) => (
                    <option key={o.value} value={o.value}>
                        {o.label}
                    </option>
                ))}
            </select>
        );
    } else if (textarea) control = <textarea {...common} className={cx(common.className, "!h-auto min-h-[44px] resize-y py-2.5")} rows={2} placeholder={placeholder} onChange={(e) => s.set(k, e.target.value)} />;
    else control = <input {...common} type={type || (it.kind === "int" || it.kind === "float" ? "number" : "text")} placeholder={placeholder || (it.default ?? "")} onChange={(e) => s.set(k, e.target.value)} />;
    return (
        <div className={className}>
            <div className="mb-1.5 flex min-h-[20px] items-center justify-between gap-3">
                <label htmlFor={"f-" + k} className="text-[13px] font-semibold">
                    {label || it.label}
                </label>
                {chip && <ApplyChip item={it} />}
            </div>
            <div className="relative">
                {control}
                {suffix && <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[13px] text-base-content/45">{suffix}</span>}
            </div>
            {err ? (
                <p id={"e-" + k} className="mt-1.5 text-[12px] text-error">
                    {err}
                </p>
            ) : (
                (hint || (locked && it.note)) && <p className="mt-1.5 text-[12px] leading-snug text-base-content/50">{locked ? it.note : hint}</p>
            )}
        </div>
    );
}

/** Secret input: shows a fixed mask + Replace; a blank value always keeps the stored credential. */
export function SecretF({ s, k, label, hint, placeholder = "Paste your key", className, chip = false, forceReplace }) {
    const it = s.item(k);
    const [replacing, setReplacing] = useState(false);
    useEffect(() => {
        if (forceReplace) setReplacing(true);
    }, [forceReplace]);
    if (!it) return null;
    const configured = it.configured;
    const locked = !it.editable;
    const err = s.errors[k];
    const showMask = configured && !replacing;
    return (
        <div className={className}>
            <div className="mb-1.5 flex min-h-[20px] items-center justify-between gap-3">
                <label htmlFor={"f-" + k} className="text-[13px] font-semibold">
                    {label || it.label}
                </label>
                {chip ? <ApplyChip item={it} /> : it.source === "env" && it.configured ? <Chip tone="info">Detected from environment</Chip> : null}
            </div>
            <div className="flex gap-2.5">
                <input
                    id={"f-" + k}
                    type={showMask ? "text" : "password"}
                    autoComplete="off"
                    disabled={showMask || locked}
                    value={showMask ? it.masked || "••••••••••••••••" : s.value(k) || ""}
                    placeholder={placeholder}
                    onChange={(e) => s.set(k, e.target.value)}
                    className={cx(inputBase, err ? "border-error/70" : "border-base-content/10", showMask && "tracking-widest")}
                />
                {configured && !locked && (
                    <Btn
                        onClick={() => {
                            if (replacing) s.set(k, "");
                            setReplacing(!replacing);
                        }}
                    >
                        {replacing ? "Cancel" : "Replace"}
                    </Btn>
                )}
            </div>
            {err ? <p className="mt-1.5 text-[12px] text-error">{err}</p> : <p className="mt-1.5 text-[12px] leading-snug text-base-content/50">{locked ? it.note : hint || (configured ? "Stored encrypted. Leave unchanged to keep it." : "Saved keys are encrypted and hidden.")}</p>}
        </div>
    );
}

export const fmtBytes = (n) => {
    if (n == null) return "—";
    const u = ["B", "KB", "MB", "GB", "TB"];
    let i = 0;
    let v = n;
    while (v >= 1024 && i < u.length - 1) (v /= 1024), i++;
    return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${u[i]}`;
};
export const fmtAgo = (iso) => {
    if (!iso) return "Never";
    const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    const d = new Date(iso);
    const today = new Date();
    const hm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
    if (d.toDateString() === today.toDateString()) return `Today, ${hm}`;
    const y = new Date(today.getTime() - 86400000);
    if (d.toDateString() === y.toDateString()) return `Yesterday, ${hm}`;
    return d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }) + ", " + hm;
};
export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "—");
export const fmtUptime = (sec) => {
    const d = Math.floor(sec / 86400);
    const h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60);
    return `${d ? d + " d " : ""}${h} h ${m} m`;
};
export function SaveBar({ s, keys, note, extra, label = "Save Changes", onSave }) {
    const d = s.dirty(keys);
    return (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-base-content/8 pt-3.5">
            <div className="text-[13px]">{d ? <Chip tone="warn">Unsaved changes</Chip> : <span className="text-base-content/50">{note || ""}</span>}</div>
            <div className="flex items-center gap-3">
                {extra}
                <Btn disabled={!d} onClick={() => s.reset(keys)}>
                    Reset Changes
                </Btn>
                <Btn kind="primary" disabled={!d} busy={s.saving} onClick={onSave || (() => s.save(keys))}>
                    {label}
                </Btn>
            </div>
        </div>
    );
}
