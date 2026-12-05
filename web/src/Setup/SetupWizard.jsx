// web/src/Setup/SetupWizard.jsx — step 3 of 3: overview → 6 steps → live review → finish.
// Everything typed here stays in memory (secrets) / sessionStorage (non-secret fields only). Nothing reaches the
// server until "Finish Installation", which runs one atomic transaction (POST /api/setup/finish). FLUX creates its
// own database, folders and keys — the person installing never types a command.
import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import { useNavigate } from "react-router";
import { ArrowLeft, ArrowRight, Check, AlertTriangle, Server, User, Mail, Lock, Plug, CheckCircle2, XCircle, Loader2, Info, Upload, FileText } from "lucide-react";
import { Brand, Badge, Button, Nudge, Field, InfoTip, Notice, PinInput, StrengthBars, ManualSetupModal, FluxStyles, inputCls, cx } from "./SetupUI";
import { setupApi, explain } from "./setupApi";
import { useSetupStatus } from "./SetupGate";
import { getApiBase } from "../Api/connection";
import Logo from "../Components/Layout/Logo"; // default export only: it exists in every version of the project's Logo

const STEPS = [
    { n: 1, key: "server", title: "Server", sub: "Name and address", icon: Server, req: true, long: "Server information", desc: "Name and address." },
    { n: 2, key: "admin", title: "Administrator", sub: "Your account", icon: User, req: true, long: "Administrator account", desc: "Your first admin login." },
    { n: 3, key: "email", title: "Email", sub: "Verification and sign-in", icon: Mail, rec: true, long: "Email configuration", desc: "Connect and test a provider.", tip: { title: "Why email matters", body: "Email proves you own the administrator address and delivers sign-in codes. Without it, codes are only printed in the server console." } },
    { n: 4, key: "pin", title: "Security PIN", sub: "Protect credentials", icon: Lock, req: true, long: "Configuration PIN", desc: "Guards sensitive credentials." },
    { n: 5, key: "integrations", title: "Integrations", sub: "Required connections", icon: Plug, req: true, long: "Integrations", desc: "TMDB, OMDb, Google, Firebase.", tip: { title: "All four are required", body: "TMDB, OMDb, Google sign-in and Firebase must be connected to finish. FLUX checks each key automatically as you enter it." } },
    { n: 6, key: "review", title: "Review", sub: "Check and finish", icon: Check, req: true, long: "Review and finish", desc: "Check everything, then finish." },
];
const READY = [
    { t: "Access to your server", s: "Where FLUX is installed.", b: "Required" },
    { t: "Admin email and password", s: "Email is confirmed by code.", b: "Required" },
    { t: "Email provider details", s: "For email sign-in and codes.", b: "Recommended" },
    { t: "API keys", s: "TMDB, OMDb, Google sign-in and Firebase.", b: "Required" },
];

const DRAFT_KEY = "flux.setup.draft";
const blank = () => ({
    server: { name: "FLUX", publicUrl: "", description: "" },
    admin: { name: "", email: "", password: "", confirm: "" },
    email: { provider: "smtp", host: "", port: "587", user: "", pass: "", security: "starttls", from: "", fromName: "", apiKey: "", accountEmail: "" },
    pin: "",
    pin2: "",
    integ: { tmdb: { apiKey: "" }, omdb: { apiKey: "" }, google: { clientId: "", clientSecret: "", callbackUrl: "" }, firebase: { serviceAccountJson: "", fileName: "" } },
});
function loadDraft() {
    try {
        const s = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "null");
        if (!s) return null;
        const b = blank();
        return { phase: s.phase, step: s.step, d: { ...b, server: { ...b.server, ...s.server }, admin: { ...b.admin, name: s.admin?.name || "", email: s.admin?.email || "" }, email: { ...b.email, ...s.email, pass: "", apiKey: "" }, integ: { ...b.integ, google: { ...b.integ.google, clientId: s.googleClientId || "", callbackUrl: s.googleCallback || "" } } } };
    } catch {
        return null;
    }
}
const saveDraft = (phase, step, d) => {
    try {
        const { pass, apiKey, ...email } = d.email;
        sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ phase, step, server: d.server, admin: { name: d.admin.name, email: d.admin.email }, email, googleClientId: d.integ.google.clientId, googleCallback: d.integ.google.callbackUrl }));
    } catch {
        /* storage unavailable */
    }
};

const emailFilled = (e) => (e.provider === "resend" ? !!(e.apiKey || e.from) : e.provider === "gmail" ? !!(e.user || e.pass) : !!(e.host || e.user || e.pass || e.from));
function emailBody(e) {
    if (e.provider === "resend") return { provider: "resend", apiKey: e.apiKey.trim(), from: e.from.trim(), fromName: e.fromName.trim(), accountEmail: e.accountEmail.trim() };
    if (e.provider === "gmail") return { provider: "gmail", user: e.user.trim(), pass: e.pass.replace(/\s+/g, ""), from: e.user.trim(), port: "587", security: "starttls", fromName: e.fromName.trim() };
    return { provider: "smtp", host: e.host.trim(), port: e.port, user: e.user.trim(), pass: e.pass, security: e.security, from: e.from.trim(), fromName: e.fromName.trim() };
}
function buildPayload(d) {
    const integrations = {};
    if (d.integ.tmdb.apiKey.trim()) integrations.tmdb = { apiKey: d.integ.tmdb.apiKey.trim() };
    if (d.integ.omdb.apiKey.trim()) integrations.omdb = { apiKey: d.integ.omdb.apiKey.trim() };
    const g = d.integ.google;
    if (g.clientId.trim() || g.clientSecret.trim()) integrations.google = { clientId: g.clientId.trim(), clientSecret: g.clientSecret.trim(), callbackUrl: g.callbackUrl.trim() || undefined };
    if (d.integ.firebase.serviceAccountJson) integrations.firebase = { serviceAccountJson: d.integ.firebase.serviceAccountJson };
    return {
        server: { name: d.server.name.trim() || "FLUX", publicUrl: d.server.publicUrl.trim(), description: d.server.description.trim() },
        admin: { name: d.admin.name.trim(), email: d.admin.email.trim(), password: d.admin.password },
        pin: d.pin,
        email: emailFilled(d.email) ? emailBody(d.email) : null,
        integrations,
    };
}
const Input = ({ error, className, ...p }) => <input {...p} className={cx(inputCls(error), className)} />;

// ─── chrome ──────────────────────────────────────────────────────────────────
function Sidebar({ step, phase, doneSet, goto }) {
    return (
        <aside className="hidden h-dvh w-[380px] shrink-0 flex-col overflow-y-auto border-r border-base-content/10 bg-base-200/30 px-10 py-[clamp(20px,5dvh,44px)] lg:flex">
            <Brand />
            <p className="mt-[clamp(20px,6.5dvh,56px)] font-mono text-[12px] uppercase tracking-[0.18em] text-base-content/50">Installation</p>
            <ol className="relative mt-[clamp(14px,3dvh,24px)] space-y-[clamp(14px,3.1dvh,26px)]">
                <span className="absolute bottom-4 left-4 top-4 w-px bg-base-content/12" aria-hidden="true" />
                {STEPS.map((s) => {
                    const active = phase === "step" && step === s.n;
                    const done = doneSet.has(s.n) && !active;
                    const can = done || active;
                    return (
                        <li key={s.n} className="relative flex items-start gap-4">
                            <button type="button" disabled={!can} onClick={() => goto(s.n)} aria-label={`Step ${s.n}: ${s.title}`} className={cx("relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-[13px] font-bold transition-colors duration-200 disabled:cursor-default", can && !active && "cursor-pointer hover:border-base-content/30", active ? "border-primary bg-primary text-primary-content" : done ? "border-base-content/10 bg-base-300 text-success" : "border-base-content/10 bg-base-300 text-base-content/60")}>
                                {done ? <Check size={14} /> : s.n}
                            </button>
                            <div className="min-w-0 pt-px">
                                <div className={cx("flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] font-semibold leading-tight", active ? "text-base-content" : "text-base-content/70")}>
                                    <button type="button" disabled={!can} onClick={() => goto(s.n)} className="cursor-pointer text-left disabled:cursor-default">
                                        {s.title}
                                    </button>
                                    {s.rec && <Badge kind="recommended">Recommended</Badge>}
                                    {s.tip && <InfoTip title={s.tip.title}>{s.tip.body}</InfoTip>}
                                </div>
                                <span className="mt-0.5 block text-[13px] text-base-content/50">{s.sub}</span>
                            </div>
                        </li>
                    );
                })}
            </ol>
            <div className="mt-auto flex items-start gap-3 rounded-xl border border-base-content/10 bg-base-100/50 p-4 text-[13px] leading-snug text-base-content/70">
                <Info size={16} className="mt-0.5 shrink-0 text-info" />
                One-time setup. Nothing is saved until the final step.
            </div>
        </aside>
    );
}

function MobileBar({ step, phase }) {
    const n = phase === "step" ? step : 0;
    return (
        <div className="sticky top-0 z-30 border-b border-base-content/10 bg-base-100/95 px-5 py-3 backdrop-blur lg:hidden">
            <div className="flex items-center justify-between">
                <Brand />
                <span className="font-mono text-[11px] uppercase tracking-wider text-base-content/55">{n ? `Step ${n} of 6` : "Overview"}</span>
            </div>
            <div className="mt-3 flex gap-1" aria-hidden="true">
                {STEPS.map((s) => (
                    <span key={s.n} className={cx("h-1 flex-1 rounded-full transition-colors duration-300", s.n <= n ? "bg-primary" : "bg-base-content/12")} />
                ))}
            </div>
        </div>
    );
}

/** Heading + scrolling content + footer that is always visible (pinned on phones). */
function Frame({ eyebrow, title, subtitle, children, footer, wide, banner }) {
    return (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col lg:h-dvh">
            <div className="min-h-0 flex-1 overflow-x-hidden px-5 pb-6 pt-6 sm:px-10 lg:overflow-y-auto lg:px-[clamp(40px,5.7vw,73px)] lg:pb-4 lg:pt-[clamp(22px,6.5dvh,52px)]">
                <div key={title} className="flux-rise mx-auto w-full lg:mx-0" style={{ maxWidth: wide ? 1040 : 900 }}>
                    <p className="font-mono text-[12px] uppercase tracking-[0.16em] text-base-content/50">{eyebrow}</p>
                    <h1 className="mt-2 text-[clamp(24px,min(7.2vw,4.9dvh),36px)] font-extrabold leading-[1.1] tracking-[-0.025em]">{title}</h1>
                    <p className="mt-2 max-w-[640px] text-[clamp(14px,2.1dvh,16px)] text-base-content/55">{subtitle}</p>
                    <div className="mt-[clamp(16px,3.6dvh,32px)]">
                        {banner}
                        {children}
                    </div>
                </div>
            </div>
            <div className="sticky bottom-0 z-20 shrink-0 border-t border-base-content/8 bg-base-100/95 px-5 py-3 backdrop-blur sm:px-10 lg:static lg:border-0 lg:bg-transparent lg:px-[clamp(40px,5.7vw,73px)] lg:pb-[clamp(16px,4.5dvh,40px)] lg:pt-3 lg:backdrop-blur-none">
                <div className="flex items-center justify-between gap-3" style={{ maxWidth: wide ? 1040 : 900 }}>
                    {footer}
                </div>
            </div>
        </div>
    );
}
const Nav = ({ onBack, onNext, nextLabel = "Continue", disabled, busy, hint }) => (
    <>
        <Button variant="ghost" onClick={onBack}>
            <ArrowLeft size={16} /> Back
        </Button>
        <div className="flex items-center gap-4">
            {hint}
            <Button onClick={onNext} disabled={disabled} busy={busy} className="min-w-[132px] px-6 sm:min-w-[150px]">
                {nextLabel}
                {!busy && (
                    <Nudge>
                        <ArrowRight size={16} />
                    </Nudge>
                )}
            </Button>
        </div>
    </>
);

// ─── step 1 · server ─────────────────────────────────────────────────────────
function StepServer({ d, set, err, status }) {
    const s = d.server;
    return (
        <div className="grid grid-cols-1 gap-8 md:grid-cols-[minmax(0,466px)_minmax(0,330px)] md:gap-14">
            <div className="space-y-[clamp(14px,2.8dvh,24px)]">
                <Field label="Server Name" htmlFor="srv-name" error={err.name} hint="Shown on sign-in pages and in emails. Leave as FLUX if unsure.">
                    <Input id="srv-name" autoFocus value={s.name} placeholder="FLUX" maxLength={60} error={err.name} onChange={(e) => set("server", { name: e.target.value })} />
                </Field>
                <Field label="Public Server URL" htmlFor="srv-url" badge="Recommended" tip={{ title: "Public Server URL", body: "The address people type to reach FLUX from outside your home (a domain or tunnel). It is used in shared and streaming links." }} error={err.publicUrl} hint={status?.detectedAddress ? `Leave empty if you only use FLUX at home. This server's local address: ${status.detectedAddress}` : "Leave empty if you only use FLUX at home."}>
                    <Input id="srv-url" value={s.publicUrl} placeholder="https://flux.example.com" inputMode="url" error={err.publicUrl} onChange={(e) => set("server", { publicUrl: e.target.value })} />
                </Field>
                <Field label="Server Description" htmlFor="srv-desc" badge="Recommended" tip={{ title: "Server Description", body: "A short line shown on sign-in pages so people know which server they are on." }} error={err.description}>
                    <Input id="srv-desc" value={s.description} placeholder="A short line about this server" maxLength={200} error={err.description} onChange={(e) => set("server", { description: e.target.value })} />
                </Field>
            </div>
            <div className="hidden md:block">
                <p className="mb-3 font-mono text-[12px] uppercase tracking-[0.16em] text-base-content/50">Live preview</p>
                <div className="rounded-xl border border-base-content/10 bg-base-200 p-5">
                    <div className="flex items-center gap-3 border-b border-base-content/10 pb-4">
                        <Logo link={false} variant="icon" size="sm" />
                        <span className="truncate text-[17px] font-bold">{s.name || "FLUX"}</span>
                    </div>
                    <div className="mt-4 grid grid-cols-3 gap-3">
                        {["bg-primary/25", "bg-warning/25", "bg-info/25"].map((c) => (
                            <div key={c} className={cx("aspect-[3/4] rounded-lg", c)} />
                        ))}
                    </div>
                    <p className="mt-4 text-[13px] text-base-content/55">This is how the name looks in the app.</p>
                </div>
            </div>
        </div>
    );
}

// ─── step 2 · administrator ──────────────────────────────────────────────────
function StepAdmin({ d, set, err, status }) {
    const a = d.admin;
    return (
        <div className="max-w-[740px]">
            <Notice>
                <span>This account becomes the first administrator. If an administrator email is already set on the server, only that email works here.</span>
                {status?.adminEmailLocked && (
                    <span className="mt-1 block text-base-content/70">
                        This server expects: <b className="font-mono">{status.adminEmailHint}</b>
                    </span>
                )}
            </Notice>
            <div className="mt-[clamp(14px,3dvh,26px)] grid gap-x-6 gap-y-[clamp(14px,2.8dvh,24px)] sm:grid-cols-2">
                <Field label="Full Name" htmlFor="adm-name" error={err.name}>
                    <Input id="adm-name" autoFocus value={a.name} placeholder="Your name" autoComplete="name" error={err.name} onChange={(e) => set("admin", { name: e.target.value })} />
                </Field>
                <Field label="Email Address" htmlFor="adm-email" error={err.email}>
                    <Input id="adm-email" type="email" value={a.email} placeholder="admin@example.com" autoComplete="email" error={err.email} onChange={(e) => set("admin", { email: e.target.value })} />
                </Field>
                <div>
                    <Field label="Password" htmlFor="adm-pw" error={err.password}>
                        <Input id="adm-pw" type="password" value={a.password} placeholder="At least 10 characters" autoComplete="new-password" error={err.password} onChange={(e) => set("admin", { password: e.target.value })} />
                    </Field>
                    <StrengthBars pw={a.password} />
                </div>
                <Field label="Confirm Password" htmlFor="adm-pw2" error={err.confirm}>
                    <Input id="adm-pw2" type="password" value={a.confirm} placeholder="Repeat password" autoComplete="new-password" error={err.confirm} onChange={(e) => set("admin", { confirm: e.target.value })} />
                </Field>
            </div>
        </div>
    );
}

// ─── step 3 · email ──────────────────────────────────────────────────────────
function TestResult({ r }) {
    if (!r) return null;
    const notes = r.ok ? r.detail?.notes || [] : [];
    return (
        <span className="block min-w-0" role="status">
            <span className={cx("flex items-start gap-2 text-[13px]", r.ok ? "text-success" : "text-error")}>
                {r.ok ? <CheckCircle2 size={16} className="mt-px shrink-0" /> : <XCircle size={16} className="mt-px shrink-0" />} <span className="min-w-0 break-words">{r.message}</span>
            </span>
            {notes.length > 0 && (
                <ul className="mt-2 space-y-1.5 text-[12.5px] leading-snug text-warning">
                    {notes.map((n, i) => (
                        <li key={i} className="flex gap-2">
                            <AlertTriangle size={14} className="mt-px shrink-0" /> <span className="min-w-0 break-words">{n.text}</span>
                        </li>
                    ))}
                </ul>
            )}
        </span>
    );
}
function StepEmail({ d, set, err, status, test, testing, result }) {
    const e = d.email;
    const envEmail = status?.envDetected?.includes("email");
    const upd = (p) => set("email", p);
    const tab = (id, label) => (
        <button key={id} type="button" role="radio" aria-checked={e.provider === id} onClick={() => upd({ provider: id })} className={cx("h-[46px] cursor-pointer rounded-[10px] border text-[14px] font-semibold transition-all duration-150 motion-safe:active:scale-[.98]", e.provider === id ? "border-primary bg-base-300 text-base-content" : "border-base-content/12 bg-base-100 text-base-content/60 hover:border-base-content/25 hover:text-base-content")}>
            {label}
        </button>
    );
    return (
        <div className="max-w-[740px]">
            {envEmail && !emailFilled(e) && (
                <Notice tone="success" className="mb-5">
                    <span>An email provider is already configured by this server's environment. It will be tested on the review step and moved into encrypted storage when you finish. Fill in the form below only to use a different provider.</span>
                    <button type="button" onClick={() => test(true)} className="ml-2 cursor-pointer font-semibold text-primary underline-offset-2 hover:underline">
                        Test it now
                    </button>
                </Notice>
            )}
            <p className="mb-2 text-[13px] font-semibold">Email Provider</p>
            <div className="grid grid-cols-3 gap-3" role="radiogroup" aria-label="Email provider">
                {tab("smtp", "SMTP")}
                {tab("resend", "Resend")}
                {tab("gmail", "Gmail")}
            </div>
            <div className="mt-[clamp(14px,2.8dvh,24px)] grid gap-x-6 gap-y-[clamp(14px,2.6dvh,22px)] sm:grid-cols-2">
                {e.provider === "smtp" && (
                    <>
                        <Field label="SMTP Host" htmlFor="em-host" error={err.host}>
                            <Input id="em-host" value={e.host} placeholder="smtp.example.com" error={err.host} onChange={(x) => upd({ host: x.target.value })} />
                        </Field>
                        <Field label="SMTP Port" htmlFor="em-port" error={err.port}>
                            <Input id="em-port" type="number" value={e.port} placeholder="587" min={1} max={65535} error={err.port} onChange={(x) => upd({ port: x.target.value })} />
                        </Field>
                        <Field label="SMTP Username" htmlFor="em-user">
                            <Input id="em-user" value={e.user} placeholder="username" autoComplete="off" onChange={(x) => upd({ user: x.target.value })} />
                        </Field>
                        <Field label="SMTP Password" htmlFor="em-pass">
                            <Input id="em-pass" type="password" value={e.pass} placeholder="Password" autoComplete="new-password" onChange={(x) => upd({ pass: x.target.value })} />
                        </Field>
                        <Field label="Sender Email" htmlFor="em-from" className="sm:col-span-2" error={err.from}>
                            <Input id="em-from" type="email" value={e.from} placeholder="no-reply@example.com" error={err.from} onChange={(x) => upd({ from: x.target.value })} />
                        </Field>
                    </>
                )}
                {e.provider === "resend" && (
                    <>
                        <Field label="Resend API Key" htmlFor="em-key" className="sm:col-span-2" error={err.apiKey} hint="Saved keys are never shown again.">
                            <Input id="em-key" type="password" value={e.apiKey} placeholder="re_…" autoComplete="off" error={err.apiKey} onChange={(x) => upd({ apiKey: x.target.value })} />
                        </Field>
                        <Field label="Sender Email" htmlFor="em-from" className="sm:col-span-2" error={err.from} hint="Must use a domain verified in your Resend account. No domain yet? Use onboarding@resend.dev.">
                            <Input id="em-from" type="email" value={e.from} placeholder="no-reply@example.com" error={err.from} onChange={(x) => upd({ from: x.target.value })} />
                        </Field>
                        <Field label="Resend Account Email (optional)" htmlFor="em-acct" className="sm:col-span-2" error={err.accountEmail} hint="The email you signed in to Resend with. Without a verified domain Resend only delivers to it, so FLUX sends every code there.">
                            <Input id="em-acct" type="email" value={e.accountEmail} placeholder="you@example.com" error={err.accountEmail} onChange={(x) => upd({ accountEmail: x.target.value })} />
                        </Field>
                    </>
                )}
                {e.provider === "gmail" && (
                    <>
                        <Field label="Gmail Address" htmlFor="em-gm" error={err.user}>
                            <Input id="em-gm" type="email" value={e.user} placeholder="you@gmail.com" autoComplete="off" error={err.user} onChange={(x) => upd({ user: x.target.value })} />
                        </Field>
                        <Field label="App Password" htmlFor="em-gp" error={err.pass} hint="A 16-character Google App Password (not your normal password).">
                            <Input id="em-gp" type="password" value={e.pass} placeholder="xxxx xxxx xxxx xxxx" autoComplete="new-password" error={err.pass} onChange={(x) => upd({ pass: x.target.value })} />
                        </Field>
                    </>
                )}
            </div>
            <div className="mt-[clamp(14px,2.8dvh,24px)] flex flex-wrap items-center gap-x-5 gap-y-3">
                <Button variant="outline" onClick={() => test(false)} busy={testing} disabled={!emailFilled(e)}>
                    Test Connection
                </Button>
                {testing ? (
                    <span className="flex items-center gap-2 text-[13px] text-base-content/60" role="status">
                        <Loader2 size={15} className="animate-spin" /> Checking the connection…
                    </span>
                ) : result ? (
                    <TestResult r={result} />
                ) : (
                    <span className="text-[13px] text-base-content/55">FLUX checks the connection by itself once the form is complete.</span>
                )}
            </div>
        </div>
    );
}

// ─── step 4 · PIN ────────────────────────────────────────────────────────────
function StepPin({ d, setRoot, err }) {
    return (
        <div className="grid grid-cols-1 gap-8 md:grid-cols-[minmax(0,420px)_minmax(0,320px)] md:gap-14">
            <div className="space-y-[clamp(16px,3.4dvh,28px)]">
                <div>
                    <p className="mb-2 text-[13px] font-semibold">Configuration PIN</p>
                    <PinInput label="Configuration PIN" value={d.pin} autoFocus error={err.pin} onChange={(v) => setRoot({ pin: v })} />
                    {err.pin && <p className="mt-2 text-[12px] text-error" role="alert">{err.pin}</p>}
                </div>
                <div>
                    <p className="mb-2 text-[13px] font-semibold">Confirm PIN</p>
                    <PinInput label="Confirm PIN" value={d.pin2} error={err.pin2} onChange={(v) => setRoot({ pin2: v })} />
                    {err.pin2 && <p className="mt-2 text-[12px] text-error" role="alert">{err.pin2}</p>}
                </div>
            </div>
            <div className="h-fit rounded-xl border border-base-content/10 bg-base-200 p-5">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-base-300 text-success">
                    <Lock size={18} />
                </span>
                <h2 className="mt-4 text-[16px] font-bold">What this PIN does</h2>
                <p className="mt-2 text-[14px] leading-relaxed text-base-content/65">FLUX asks for it before anyone changes, replaces or removes sensitive credentials. It is separate from your login password and stored securely, never as plain text.</p>
            </div>
        </div>
    );
}

// ─── step 5 · integrations (all four REQUIRED, filled in order, each verified automatically) ───
const ORDER = ["tmdb", "omdb", "google", "firebase"];
const INTEG = {
    tmdb: { name: "TMDB", blurb: "Adds posters, titles and descriptions to your library.", tip: { title: "Why TMDB matters", body: "Without it your library shows file names only. With it you get posters, descriptions, cast and genres." } },
    omdb: { name: "OMDb", blurb: "Adds IMDb ratings and extra details.", tip: { title: "OMDb", body: "Adds IMDb ratings and extra details on top of TMDB. Free key at omdbapi.com/apikey.aspx." } },
    google: { name: "Google Sign-In", blurb: "Lets people sign in with a Google account.", tip: { title: "Google Sign-In", body: "Needs an OAuth client from Google Cloud → APIs & Services → Credentials." } },
    firebase: { name: "Firebase", blurb: "Sends push notifications to phones and browsers.", tip: { title: "Firebase", body: "Firebase console → Project settings → Service accounts → Generate new private key." } },
};
const isJson = (t) => {
    try {
        return JSON.parse(t)?.type === "service_account";
    } catch {
        return false;
    }
};
/** What was typed for an integration (used to detect edits after a successful check). */
const integSig = (k, d) => JSON.stringify(k === "tmdb" ? d.integ.tmdb.apiKey.trim() : k === "omdb" ? d.integ.omdb.apiKey.trim() : k === "google" ? [d.integ.google.clientId.trim(), d.integ.google.clientSecret.trim(), d.integ.google.callbackUrl.trim()] : d.integ.firebase.serviceAccountJson.length);
const integFilled = (k, d) => (k === "tmdb" ? d.integ.tmdb.apiKey.trim().length >= 16 : k === "omdb" ? d.integ.omdb.apiKey.trim().length >= 6 : k === "google" ? /\.apps\.googleusercontent\.com$/i.test(d.integ.google.clientId.trim()) && d.integ.google.clientSecret.trim().length >= 8 : isJson(d.integ.firebase.serviceAccountJson));
const mask = (v) => (!v ? "" : v.length <= 8 ? "••••••••" : "••••••••" + v.slice(-4));

function StepStatus({ r, checking }) {
    if (checking)
        return (
            <span className="flex items-center gap-2 text-[13px] text-base-content/60" role="status">
                <Loader2 size={15} className="animate-spin" /> Checking with the provider…
            </span>
        );
    return <TestResult r={r} />;
}

function StepIntegrations({ d, set, status, sub, setSub, results, checking, runTest }) {
    const env = status?.envDetected || [];
    const upd = (k, p) => set("integ", { [k]: { ...d.integ[k], ...p } });
    const okOf = (k) => !!results[k]?.ok && results[k].sig === integSig(k, d);
    const unlocked = (i) => i === 0 || ORDER.slice(0, i).every(okOf);
    const k = ORDER[sub];
    const cur = INTEG[k];
    const fromEnv = env.includes(k) && !integFilled(k, d);
    const callbackDefault = `${(getApiBase() || window.location.origin).replace(/\/$/, "")}/auth/google/callback`;
    const readFile = (file) => {
        if (!file) return;
        const fr = new FileReader();
        fr.onload = () => upd("firebase", { serviceAccountJson: String(fr.result || ""), fileName: file.name });
        fr.readAsText(file);
    };
    const stateOf = (i) => {
        const key = ORDER[i];
        if (checking === key) return { icon: <Loader2 size={14} className="animate-spin text-base-content/60" />, text: "Checking…" };
        if (okOf(key)) return { icon: <CheckCircle2 size={15} className="text-success" />, text: "Verified" };
        if (results[key] && !results[key].ok && results[key].sig === integSig(key, d)) return { icon: <XCircle size={15} className="text-error" />, text: "Fix needed" };
        if (!unlocked(i)) return { icon: <Lock size={13} className="text-base-content/35" />, text: "Locked" };
        return { icon: <span className="h-2 w-2 rounded-full bg-primary" />, text: "Required" };
    };
    return (
        <div>
            <div className="mb-5 flex items-center gap-3 rounded-xl border border-base-content/10 bg-base-200 px-4 py-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
                    <Plug size={16} />
                </span>
                <p className="text-[13.5px] leading-snug">
                    <b>All four are required.</b> Fill them in order — FLUX checks each one automatically as you type, and the next one unlocks when it is verified.
                </p>
            </div>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-[250px_minmax(0,1fr)]">
                <div className="grid grid-cols-2 gap-1 rounded-xl border border-base-content/10 bg-base-200 p-1.5 md:flex md:h-fit md:flex-col" role="tablist" aria-label="Integrations">
                    {ORDER.map((key, i) => {
                        const st = stateOf(i);
                        const can = unlocked(i);
                        return (
                            <button key={key} type="button" role="tab" aria-selected={sub === i} disabled={!can} onClick={() => setSub(i)} className={cx("flex min-h-[44px] min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 text-left text-[13.5px] font-semibold transition-colors duration-150 disabled:cursor-not-allowed sm:px-3.5 sm:text-[14px]", can && "cursor-pointer", sub === i ? "bg-base-300 text-base-content" : can ? "text-base-content/70 hover:bg-base-300/50 hover:text-base-content" : "text-base-content/35")}>
                                <span className="flex h-5 w-5 shrink-0 items-center justify-center">{st.icon}</span>
                                <span className="min-w-0 flex-1 truncate">{INTEG[key].name}</span>
                                <span className={cx("hidden shrink-0 text-[11px] font-medium min-[420px]:inline", st.text === "Verified" ? "text-success" : st.text === "Fix needed" ? "text-error" : "text-base-content/45")}>{st.text}</span>
                            </button>
                        );
                    })}
                </div>
                <div key={k} className="flux-rise min-w-0 rounded-xl border border-base-content/10 bg-base-200 p-5 sm:p-6">
                    <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="text-[20px] font-bold">{cur.name}</h2>
                        <Badge kind="required">Required</Badge>
                        <InfoTip title={cur.tip.title}>{cur.tip.body}</InfoTip>
                    </div>
                    <p className="mt-1 text-[14px] text-base-content/60">{cur.blurb}</p>
                    {fromEnv && (
                        <Notice tone="success" className="mt-4">
                            Provided by this server's environment (.env). It moves into encrypted storage when you finish — nothing to enter. You can still paste a different one below.
                        </Notice>
                    )}
                    <div className="mt-5 space-y-4">
                        {k === "tmdb" && (
                            <Field label="TMDB API Key" htmlFor="i-tmdb" hint="Paste the v3 API key or the v4 read-access token — FLUX works out which. Saved keys are never shown again.">
                                <Input id="i-tmdb" autoFocus type="password" value={d.integ.tmdb.apiKey} placeholder="Paste your key" autoComplete="off" onChange={(e) => upd("tmdb", { apiKey: e.target.value })} />
                            </Field>
                        )}
                        {k === "omdb" && (
                            <Field label="OMDb API Key" htmlFor="i-omdb" hint="Saved keys are never shown again.">
                                <Input id="i-omdb" autoFocus type="password" value={d.integ.omdb.apiKey} placeholder="Paste your key" autoComplete="off" onChange={(e) => upd("omdb", { apiKey: e.target.value })} />
                            </Field>
                        )}
                        {k === "google" && (
                            <>
                                <Field label="Client ID" htmlFor="i-gid">
                                    <Input id="i-gid" autoFocus value={d.integ.google.clientId} placeholder="1234567890-abc.apps.googleusercontent.com" autoComplete="off" onChange={(e) => upd("google", { clientId: e.target.value })} />
                                </Field>
                                <Field label="Client Secret" htmlFor="i-gsec" hint="Saved keys are never shown again.">
                                    <Input id="i-gsec" type="password" value={d.integ.google.clientSecret} placeholder="Paste your secret" autoComplete="off" onChange={(e) => upd("google", { clientSecret: e.target.value })} />
                                </Field>
                                <Field label="Callback URL" htmlFor="i-gcb" hint="Add this exact address as an authorised redirect URI in Google Cloud.">
                                    <Input id="i-gcb" value={d.integ.google.callbackUrl} placeholder={callbackDefault} onChange={(e) => upd("google", { callbackUrl: e.target.value })} />
                                </Field>
                            </>
                        )}
                        {k === "firebase" && (
                            <Field label="Service account JSON" hint="The private key is stored encrypted and never shown again.">
                                <label className="group flex cursor-pointer items-center gap-4 rounded-xl border border-dashed border-base-content/20 bg-base-100 p-4 transition-colors hover:border-primary/50">
                                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-base-300 text-primary transition-transform group-hover:scale-105">
                                        <Upload size={17} />
                                    </span>
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-[14px] font-semibold">{d.integ.firebase.fileName || "Choose service-account.json"}</span>
                                        <span className="block text-[12px] text-base-content/55">{d.integ.firebase.serviceAccountJson ? (isJson(d.integ.firebase.serviceAccountJson) ? "File loaded" : "This is not a service-account file") : "Firebase console → Project settings → Service accounts"}</span>
                                    </span>
                                    <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => readFile(e.target.files?.[0])} />
                                </label>
                            </Field>
                        )}
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                            <Button variant="outline" size="sm" disabled={checking === k || (!fromEnv && !integFilled(k, d))} onClick={() => runTest(k, true)}>
                                Test Connection
                            </Button>
                            <StepStatus r={results[k]?.sig === integSig(k, d) ? results[k] : null} checking={checking === k} />
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

// ─── step 6 · review ─────────────────────────────────────────────────────────
function ReviewCard({ icon: I, tone, title, lines, action, onAction, bad }) {
    return (
        <div className={cx("flex min-w-0 items-center gap-4 rounded-xl border bg-base-200 p-4 transition-colors", bad ? "border-error/60" : "border-base-content/10")}>
            <span className={cx("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-base-300", tone)}>
                <I size={19} />
            </span>
            <div className="min-w-0 flex-1">
                <p className="text-[15px] font-bold leading-tight">{title}</p>
                {lines.map((l, i) => (
                    <p key={i} className="truncate text-[13px] leading-snug text-base-content/65">
                        {l}
                    </p>
                ))}
            </div>
            <button type="button" onClick={onAction} className={cx("h-9 shrink-0 cursor-pointer rounded-lg border px-4 text-[13px] font-semibold transition-colors duration-150", bad ? "border-error/60 text-error hover:bg-error/10" : "border-base-content/15 hover:bg-base-300")}>
                {action}
            </button>
        </div>
    );
}
function StepReview({ d, review, reviewing, goto, status, rerun }) {
    const checks = review?.checks || [];
    const by = (id) => checks.find((c) => c.id === id);
    const e = d.email;
    const env = status?.envDetected || [];
    const integRows = [
        ["tmdb", "TMDB", d.integ.tmdb.apiKey ? `API key ${mask(d.integ.tmdb.apiKey.trim())}` : env.includes("tmdb") ? "From the server environment" : "Missing"],
        ["omdb", "OMDb", d.integ.omdb.apiKey ? `API key ${mask(d.integ.omdb.apiKey.trim())}` : env.includes("omdb") ? "From the server environment" : "Missing"],
        ["google", "Google sign-in", d.integ.google.clientId ? `${d.integ.google.clientId.trim()} · secret ${mask(d.integ.google.clientSecret.trim())}` : env.includes("google") ? "From the server environment" : "Missing"],
        ["firebase", "Firebase", d.integ.firebase.serviceAccountJson ? `${d.integ.firebase.fileName || "service-account.json"}${(() => { try { return " · " + JSON.parse(d.integ.firebase.serviceAccountJson).project_id; } catch { return ""; } })()} · private key hidden` : env.includes("firebase") ? "From the server environment" : "Missing"],
    ];
    const emailLines = !emailFilled(e)
        ? [status?.envDetected?.includes("email") ? "Provided by the server environment" : "Skipped — codes print in the server console"]
        : e.provider === "resend"
          ? [`Resend · sender ${e.from}`, `API key ${mask(e.apiKey.trim())}`, ...(e.accountEmail.trim() ? [`Account email ${e.accountEmail.trim()} (test mode: codes are delivered here)`] : [])]
          : e.provider === "gmail"
            ? [`Gmail · ${e.user}`, `App password ${mask(e.pass.replace(/\s+/g, ""))}`]
            : [`SMTP · ${e.host}:${e.port} (${e.security === "ssl" ? "SSL" : "STARTTLS"})`, `User ${e.user || "—"} · password ${mask(e.pass)}`, `Sender ${e.from}`];
    const errs = review?.errors ?? 0;
    const icon = (s) => (s === "ok" ? <CheckCircle2 size={18} className="text-success" /> : s === "error" ? <XCircle size={18} className="text-error" /> : <AlertTriangle size={18} className="text-warning" />);
    return (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
            <div className="min-w-0 space-y-3">
                <ReviewCard icon={Server} tone="text-primary" title="Server" lines={[d.server.name || "FLUX", d.server.publicUrl || "Local network only", d.server.description].filter(Boolean)} action="Edit" onAction={() => goto(1)} bad={by("server")?.status === "error"} />
                <ReviewCard icon={User} tone="text-info" title="Administrator" lines={[d.admin.name, d.admin.email, "Password set · this email becomes the administrator"]} action="Edit" onAction={() => goto(2)} bad={by("admin")?.status === "error"} />
                <ReviewCard icon={Mail} tone="text-warning" title="Email" lines={emailLines} action={by("email")?.status === "error" ? "Fix" : "Edit"} onAction={() => goto(3)} bad={by("email")?.status === "error"} />
                <ReviewCard icon={Lock} tone="text-success" title="Configuration PIN" lines={["PIN set, 6 digits", "Stored as a secure hash"]} action="Edit" onAction={() => goto(4)} bad={by("pin")?.status === "error"} />
                <div className="rounded-xl border border-base-content/10 bg-base-200 p-4">
                    <div className="flex items-center gap-3">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-base-300 text-primary">
                            <Plug size={19} />
                        </span>
                        <p className="text-[15px] font-bold">Integrations</p>
                    </div>
                    <ul className="mt-3 divide-y divide-base-content/8">
                        {integRows.map(([id, name, value], i) => {
                            const c = by(id);
                            return (
                                <li key={id} className="flex items-center gap-3 py-2.5">
                                    <span className="shrink-0">{c?.status === "ok" ? <CheckCircle2 size={16} className="text-success" /> : c?.status === "error" ? <XCircle size={16} className="text-error" /> : <Loader2 size={15} className="animate-spin text-base-content/40" />}</span>
                                    <div className="min-w-0 flex-1">
                                        <p className="text-[13.5px] font-semibold leading-tight">{name}</p>
                                        <p className="truncate font-mono text-[12px] text-base-content/60">{value}</p>
                                    </div>
                                    <button type="button" onClick={() => goto(5, i)} className={cx("h-8 shrink-0 cursor-pointer rounded-lg border px-3 text-[12px] font-semibold transition-colors", c?.status === "error" ? "border-error/60 text-error hover:bg-error/10" : "border-base-content/15 hover:bg-base-300")}>
                                        {c?.status === "error" ? "Fix" : "Edit"}
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            </div>
            <div className="min-w-0 space-y-3">
                <div className="rounded-xl border border-base-content/10 bg-base-200 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-[16px] font-bold">Installation checks</h2>
                        {review && <span className={cx("rounded-md px-2.5 py-1 text-[11px] font-semibold", errs ? "bg-error/15 text-error" : "bg-base-300 text-base-content/70")}>{`${review.passed} passed${errs ? ` · ${errs} error${errs > 1 ? "s" : ""}` : ""}${review.notices ? ` · ${review.notices} notice${review.notices > 1 ? "s" : ""}` : ""}`}</span>}
                    </div>
                    <div className="mt-2 divide-y divide-base-content/8">
                        {reviewing && !review && (
                            <p className="flex items-center gap-2 py-5 text-[13px] text-base-content/60">
                                <Loader2 size={15} className="animate-spin" /> Running live checks…
                            </p>
                        )}
                        {checks.map((c) => (
                            <div key={c.id} className="flex items-start gap-3 py-3">
                                <span className="mt-px shrink-0">{icon(c.status)}</span>
                                <div className="min-w-0">
                                    <p className="text-[14px] font-semibold leading-tight">{c.title}</p>
                                    <p className={cx("mt-0.5 text-[13px] leading-snug", c.status === "error" ? "text-error" : c.status === "notice" ? "text-warning" : "text-base-content/60")}>{c.message}</p>
                                </div>
                            </div>
                        ))}
                    </div>
                    {review && (
                        <button type="button" onClick={rerun} disabled={reviewing} className="mt-2 cursor-pointer text-[13px] font-semibold text-primary hover:underline disabled:cursor-wait disabled:opacity-50">
                            {reviewing ? "Checking…" : "Run checks again"}
                        </button>
                    )}
                </div>
                <Notice>{emailFilled(e) || status?.envDetected?.includes("email") ? <>After you finish, we send a code to {d.admin.email}. Confirm it, then sign in from the normal login page.</> : <>Email is not set up, so the verification code for {d.admin.email} is printed in the server console (docker logs). You can add email later in Settings.</>}</Notice>
            </div>
        </div>
    );
}

// ─── overview ────────────────────────────────────────────────────────────────
function Overview({ onBack, onStart, onManual }) {
    const [ticks, setTicks] = useState({});
    return (
        <Frame
            eyebrow="Setup overview"
            title="Here's what we'll set up"
            subtitle="Six short steps, one screen each. You can go back at any time."
            wide
            footer={
                <>
                    <Button variant="ghost" onClick={onBack}>
                        <ArrowLeft size={16} /> Back
                    </Button>
                    <div className="flex items-center gap-4">
                        <button type="button" onClick={onManual} className="hidden cursor-pointer text-[13px] text-base-content/55 underline-offset-4 transition-colors hover:text-base-content hover:underline sm:inline-flex sm:items-center sm:gap-1.5">
                            <FileText size={14} /> Prefer a .env file?
                        </button>
                        <Button onClick={onStart} className="px-7">
                            Start Setup
                            <Nudge>
                                <ArrowRight size={16} />
                            </Nudge>
                        </Button>
                    </div>
                </>
            }
        >
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,280px)_minmax(0,1fr)] lg:gap-8">
                <div>
                    <div className="grid grid-cols-2 gap-3">
                        <div className="rounded-xl border border-base-content/10 bg-base-200 px-4 py-3">
                            <p className="text-[13px] text-base-content/60">Time</p>
                            <p className="text-[16px] font-bold">About 5 min</p>
                        </div>
                        <div className="rounded-xl border border-base-content/10 bg-base-200 px-4 py-3">
                            <p className="text-[13px] text-base-content/60">Steps</p>
                            <p className="text-[16px] font-bold">6</p>
                        </div>
                    </div>
                    <p className="mt-[clamp(14px,3dvh,26px)] text-[16px] font-bold">Have this ready</p>
                    <ul className="mt-2 divide-y divide-base-content/8 border-t border-base-content/8">
                        {READY.map((r, i) => (
                            <li key={r.t}>
                                <label className="flex cursor-pointer items-start gap-3 py-[clamp(8px,1.7dvh,14px)]">
                                    <input type="checkbox" checked={!!ticks[i]} onChange={(e) => setTicks({ ...ticks, [i]: e.target.checked })} className={cx("checkbox checkbox-sm mt-0.5 cursor-pointer", r.b === "Required" ? "border-error/70" : "border-base-content/30")} />
                                    <span className="min-w-0 flex-1">
                                        <span className="block text-[14px] font-semibold leading-tight">{r.t}</span>
                                        <span className="block text-[12.5px] text-base-content/55">{r.s}</span>
                                    </span>
                                    <Badge kind={r.b === "Required" ? "required" : "recommended"}>{r.b}</Badge>
                                </label>
                            </li>
                        ))}
                    </ul>
                    <button type="button" onClick={onManual} className="mt-3 cursor-pointer text-[13px] text-base-content/55 underline-offset-4 hover:text-base-content hover:underline sm:hidden">
                        Prefer a .env file?
                    </button>
                </div>
                <ol className="relative space-y-[clamp(8px,1.6dvh,12px)]">
                    <span className="absolute bottom-6 left-[15px] top-6 w-px bg-base-content/10" aria-hidden="true" />
                    {STEPS.map((s) => (
                        <li key={s.n} className="relative flex items-center gap-3 sm:gap-4">
                            <span className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-base-content/10 bg-base-300 text-[13px] font-bold text-base-content/70">{s.n}</span>
                            <div className="flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-base-content/10 bg-base-200 px-4 py-[clamp(8px,1.6dvh,13px)]">
                                <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-base-300 text-primary sm:flex">
                                    <s.icon size={18} />
                                </span>
                                <div className="min-w-0 flex-1">
                                    <p className="text-[14.5px] font-bold leading-tight">{s.long}</p>
                                    <p className="mt-0.5 text-[12.5px] leading-snug text-base-content/55">{s.desc}</p>
                                </div>
                                <Badge kind={s.req ? "required" : "recommended"}>{s.req ? "Required" : "Recommended"}</Badge>
                                {s.tip && <InfoTip title={s.tip.title} align="right">{s.tip.body}</InfoTip>}
                            </div>
                        </li>
                    ))}
                </ol>
            </div>
        </Frame>
    );
}

function Done({ result, email }) {
    return (
        <div className="flex min-h-dvh flex-1 items-center justify-center p-6">
            <div className="flux-rise w-full max-w-md rounded-2xl border border-base-content/10 bg-base-200 p-8 text-center">
                <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-success/15 text-success">
                    <Check size={26} />
                </span>
                <h1 className="mt-5 text-[26px] font-extrabold">FLUX is installed</h1>
                <p className="mt-3 text-[14px] leading-relaxed text-base-content/65">
                    {result.codeSent && result.deliveredTo ? <>Resend is in test mode, so the verification code for <b>{email}</b> was sent to your Resend account email <b>{result.deliveredTo}</b> — check that inbox (and spam). Enter it on the verification page, then sign in.</> : result.codeSent ? <>We sent a verification code to <b>{email}</b> — check the spam folder too. Confirm it, then sign in from the normal login page.</> : result.mailError ? <>The account is ready, but the mail provider could not send the code to <b>{email}</b> ({result.mailError}). Sign in and use <b>Resend code</b> on the verification page, or fix email in Settings → Email.</> : result.consoleFallback ? <>Email is not set up, so your verification code is printed in the server console (docker logs). Sign in with <b>{email}</b> and enter it there.</> : <>Sign in with <b>{email}</b>. If no code arrives, request a new one on the verification page.</>}
                </p>
                <Button className="mt-7 w-full" onClick={() => window.location.assign("/login")}>
                    Continue to sign in
                    <Nudge>
                        <ArrowRight size={16} />
                    </Nudge>
                </Button>
            </div>
        </div>
    );
}

// ─── wizard ──────────────────────────────────────────────────────────────────
export default function SetupWizard() {
    const nav = useNavigate();
    const { data: status } = useSetupStatus();
    const draft = useMemo(loadDraft, []);
    const [phase, setPhase] = useState(draft?.phase === "step" ? "step" : "overview");
    const [step, setStep] = useState(draft?.step || 1);
    const [doneSet, setDoneSet] = useState(new Set());
    const [d, setD] = useState(draft?.d || blank());
    const [err, setErr] = useState({});
    const [busy, setBusy] = useState(false);
    const [testing, setTesting] = useState(false);
    const [emailResult, setEmailResult] = useState(null);
    const [sub, setSub] = useState(0); // which integration (TMDB → OMDb → Google → Firebase) is on screen
    const [results, setResults] = useState({}); // per integration: { ok, message, sig }
    const [checking, setChecking] = useState(null);
    const [review, setReview] = useState(null);
    const [reviewing, setReviewing] = useState(false);
    const [banner, setBanner] = useState("");
    const [finished, setFinished] = useState(null);
    const [manual, setManual] = useState(false);

    useEffect(() => saveDraft(phase, step, d), [phase, step, d]);
    useEffect(() => {
        const h = (e) => phase === "step" && step > 1 && !finished && e.preventDefault();
        window.addEventListener("beforeunload", h);
        return () => window.removeEventListener("beforeunload", h);
    }, [phase, step, finished]);

    const set = useCallback((k, p) => setD((x) => ({ ...x, [k]: { ...x[k], ...p } })), []);
    const setRoot = useCallback((p) => setD((x) => ({ ...x, ...p })), []);
    const goto = (n, subIdx) => {
        setErr({});
        setBanner("");
        if (n === 5 && subIdx !== undefined) setSub(subIdx);
        setStep(n);
        setPhase("step");
    };

    const runReview = useCallback(async () => {
        setReviewing(true);
        try {
            setReview(await setupApi.review(buildPayload(d)));
        } catch (e) {
            setReview(null);
            setBanner(explain(e).message);
        } finally {
            setReviewing(false);
        }
    }, [d]);
    useEffect(() => {
        if (phase === "step" && step === 6) {
            setReview(null);
            runReview();
        }
    }, [phase, step]); // eslint-disable-line

    const testEmail = async (useEnv) => {
        setTesting(true);
        setEmailResult(null);
        try {
            const r = await setupApi.testEmail(useEnv ? { useEnvironment: true } : emailBody(d.email));
            setEmailResult({ ...r, sig: useEnv ? "env" : emailSig });
        } catch (e) {
            setEmailResult({ ok: false, message: explain(e).message, sig: useEnv ? "env" : emailSig });
        } finally {
            setTesting(false);
        }
    };
    // Verify one integration against the real provider. `sig` records what was typed, so an edit invalidates the result.
    const runTest = useCallback(
        async (kind, manual) => {
            const i = d.integ;
            const body = { tmdb: { apiKey: i.tmdb.apiKey }, omdb: { apiKey: i.omdb.apiKey }, google: i.google, firebase: { serviceAccountJson: i.firebase.serviceAccountJson } }[kind];
            const sig = integSig(kind, d);
            setChecking(kind);
            try {
                const res = await setupApi.testIntegration(kind, body);
                setResults((r) => ({ ...r, [kind]: { ok: !!res.ok, message: res.message, sig } }));
            } catch (e) {
                setResults((r) => ({ ...r, [kind]: { ok: false, message: explain(e).message, sig } }));
            } finally {
                setChecking((c) => (c === kind ? null : c));
            }
        },
        [d],
    );
    // Automatic checks: as soon as what was typed looks complete (debounced), or immediately for values the server's .env already has.
    const curKind = ORDER[sub];
    const curSig = integSig(curKind, d);
    useEffect(() => {
        if (phase !== "step" || step !== 5) return;
        const done = results[curKind]?.sig === curSig;
        if (done || checking === curKind) return;
        const fromEnv = (status?.envDetected || []).includes(curKind) && !integFilled(curKind, d);
        if (!fromEnv && !integFilled(curKind, d)) return;
        const t = setTimeout(() => runTest(curKind), fromEnv ? 0 : 900);
        return () => clearTimeout(t);
    }, [phase, step, curKind, curSig, results, checking, status, runTest]); // eslint-disable-line
    // Email: same idea — verify the connection by itself once the form is complete.
    const emailSig = JSON.stringify([d.email.provider, d.email.host, d.email.port, d.email.user, d.email.pass, d.email.security, d.email.from, d.email.apiKey, d.email.accountEmail]);
    const emailComplete = (() => {
        const e = d.email;
        const ok = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
        return e.provider === "smtp" ? !!e.host.trim() && +e.port >= 1 && ok.test(e.from.trim()) : e.provider === "resend" ? e.apiKey.trim().length >= 8 && ok.test(e.from.trim()) && (!e.accountEmail.trim() || ok.test(e.accountEmail.trim())) : /@(gmail|googlemail)\.com$/i.test(e.user.trim()) && e.pass.replace(/\s+/g, "").length >= 8;
    })();
    useEffect(() => {
        if (phase !== "step" || step !== 3 || !emailComplete || emailResult?.sig === emailSig || testing) return;
        const t = setTimeout(() => testEmail(false), 1000);
        return () => clearTimeout(t);
    }, [phase, step, emailComplete, emailSig, emailResult, testing]); // eslint-disable-line

    async function next() {
        const errors = {};
        setBanner("");
        const remote = async (kind) => {
            setBusy(true);
            try {
                Object.assign(errors, (await setupApi.validate(kind, buildPayload(d))).fields);
            } catch (e) {
                setBanner(explain(e).message);
                errors._ = 1;
            }
            setBusy(false);
        };
        if (step === 1) {
            await remote("server");
        } else if (step === 2) {
            const a = d.admin;
            if (!a.name.trim()) errors.name = "Enter your name";
            if (!a.email.trim()) errors.email = "Enter an email address";
            if (a.password.length < 10) errors.password = "Use at least 10 characters";
            if (a.password !== a.confirm) errors.confirm = "The passwords do not match";
            if (!Object.keys(errors).length) await remote("admin");
        } else if (step === 3) {
            const e = d.email;
            if (emailFilled(e)) {
                if (e.provider === "smtp") {
                    if (!e.host.trim()) errors.host = "Enter the SMTP host";
                    if (!(+e.port >= 1 && +e.port <= 65535)) errors.port = "Enter a port from 1 to 65535";
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.from.trim())) errors.from = "Enter a valid sender email";
                } else if (e.provider === "resend") {
                    if (!e.apiKey.trim()) errors.apiKey = "Enter your Resend API key";
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.from.trim())) errors.from = "Enter a valid sender email";
                    if (e.accountEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.accountEmail.trim())) errors.accountEmail = "Enter a valid email address";
                } else {
                    if (!/^[^\s@]+@(gmail|googlemail)\.com$/i.test(e.user.trim())) errors.user = "Enter your Gmail address";
                    if (e.pass.replace(/\s+/g, "").length < 8) errors.pass = "Enter your Google App Password";
                }
            }
        } else if (step === 4) {
            if (!/^\d{6}$/.test(d.pin)) errors.pin = "Enter a 6-digit PIN";
            else if (/^(\d)\1{5}$/.test(d.pin) || "0123456789".includes(d.pin) || "9876543210".includes(d.pin)) errors.pin = "Choose a PIN that is not a repeated or sequential number";
            if (!errors.pin && d.pin !== d.pin2) errors.pin2 = "The PINs do not match";
        }
        if (Object.keys(errors).length) return setErr(errors);
        setErr({});
        setDoneSet((s) => new Set(s).add(step));
        setStep(step + 1);
    }

    async function finish() {
        setBusy(true);
        setBanner("");
        try {
            const r = await setupApi.finish(buildPayload(d));
            try {
                sessionStorage.removeItem(DRAFT_KEY);
            } catch {
                /* ignore */
            }
            setFinished(r);
        } catch (e) {
            const x = explain(e);
            if (x.code === "ALREADY_INSTALLED") return window.location.assign("/login");
            setBanner(x.message);
            runReview();
        } finally {
            setBusy(false);
        }
    }

    if (finished)
        return (
            <div className="flex min-h-dvh bg-base-100 text-base-content">
                <FluxStyles />
                <Done result={finished} email={d.admin.email} />
            </div>
        );

    const integOk = !!results[curKind]?.ok && results[curKind].sig === curSig;
    const emailBlocked = emailFilled(d.email) && !(emailResult?.ok && emailResult.sig === emailSig);
    const common = { d, set, err, status };
    const frames = {
        1: { eyebrow: "Step 1 of 6", title: "Server information", sub: "Basic details about this FLUX installation.", body: <StepServer {...common} /> },
        2: { eyebrow: "Step 2 of 6", title: "Administrator account", sub: "Create the account that will manage your installation.", body: <StepAdmin {...common} /> },
        3: { eyebrow: "Step 3 of 6", title: "Email configuration", sub: "Used to verify the administrator and send sign-in codes.", body: <StepEmail {...common} test={testEmail} testing={testing} result={emailResult && (emailResult.sig === emailSig || emailResult.sig === "env") ? emailResult : null} /> },
        4: { eyebrow: "Step 4 of 6", title: "Configuration PIN", sub: "A separate PIN that guards your sensitive credentials.", body: <StepPin d={d} setRoot={setRoot} err={err} /> },
        5: { eyebrow: "Step 5 of 6", title: "Required integrations", sub: "Connect all four to continue. Each one is checked automatically as you enter it.", body: <StepIntegrations {...common} sub={sub} setSub={setSub} results={results} checking={checking} runTest={runTest} /> },
        6: { eyebrow: "Step 6 of 6", title: "Review and finish", sub: "Read through everything once. Secrets are hidden. Use Edit to change anything.", body: <StepReview d={d} review={review} reviewing={reviewing} goto={goto} status={status} rerun={runReview} /> },
    };
    const f = frames[step];
    const errors = review?.errors ?? 0;
    const bannerEl = banner ? (
        <Notice tone="error" className="mb-5">
            {banner}
        </Notice>
    ) : null;

    return (
        <div className="flex min-h-dvh flex-col overflow-x-hidden bg-base-100 text-base-content lg:h-dvh lg:flex-row lg:overflow-hidden">
            <FluxStyles />
            <Sidebar step={step} phase={phase} doneSet={doneSet} goto={goto} />
            <MobileBar step={step} phase={phase} />
            {phase === "overview" ? (
                <Overview onBack={() => nav("/setup/introduction")} onStart={() => goto(1)} onManual={() => setManual(true)} />
            ) : (
                <Frame
                    eyebrow={f.eyebrow}
                    title={f.title}
                    subtitle={f.sub}
                    wide={step >= 5}
                    banner={bannerEl}
                    footer={
                        step === 6 ? (
                            <>
                                <Button variant="ghost" onClick={() => goto(5)}>
                                    <ArrowLeft size={16} /> Back
                                </Button>
                                <div className="flex items-center gap-4">
                                    {errors > 0 && <span className="hidden text-[13px] text-error sm:inline">{`Fix ${errors} error${errors > 1 ? "s" : ""} to continue`}</span>}
                                    <Button onClick={finish} disabled={reviewing || !review || errors > 0} busy={busy} className="px-6">
                                        Finish Installation {!busy && <Check size={16} />}
                                    </Button>
                                </div>
                            </>
                        ) : step === 5 ? (
                            <>
                                <Button variant="ghost" onClick={() => (sub > 0 ? setSub(sub - 1) : goto(4))}>
                                    <ArrowLeft size={16} /> Back
                                </Button>
                                <div className="flex items-center gap-4">
                                    {!integOk && <span className="hidden text-[13px] text-base-content/55 sm:inline">{checking === curKind ? "Checking…" : `Verify ${INTEG[curKind].name} to continue`}</span>}
                                    <Button
                                        onClick={() => {
                                            if (sub < ORDER.length - 1) setSub(sub + 1);
                                            else {
                                                setDoneSet((x) => new Set(x).add(5));
                                                goto(6);
                                            }
                                        }}
                                        disabled={!integOk}
                                        className="min-w-[150px] px-6"
                                    >
                                        {sub < ORDER.length - 1 ? `Next: ${INTEG[ORDER[sub + 1]].name}` : "Review Setup"}
                                        <Nudge>
                                            <ArrowRight size={16} />
                                        </Nudge>
                                    </Button>
                                </div>
                            </>
                        ) : (
                            <Nav
                                onBack={() => (step === 1 ? setPhase("overview") : goto(step - 1))}
                                onNext={next}
                                busy={busy}
                                disabled={step === 3 && emailBlocked}
                                hint={step === 3 && emailBlocked ? <span className="hidden text-[13px] text-base-content/55 sm:inline">{testing ? "Checking…" : "Verify the connection, or clear the fields to skip"}</span> : null}
                            />
                        )
                    }
                >
                    {f.body}
                </Frame>
            )}
            {manual && <ManualSetupModal onClose={() => setManual(false)} />}
        </div>
    );
}
