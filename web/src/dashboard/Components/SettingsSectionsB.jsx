// web/src/Dashboard/Components/SettingsSectionsB.jsx — Settings tabs: Email · Metadata · Authentication · Notifications
import { useEffect, useRef, useState } from "react";
import { Mail, Film, KeyRound, Bell, Trash2, Upload, Mail as MailIcon } from "lucide-react";
import { settingsApi } from "../Api/settingsApi";
import { Card, Row, Btn, Chip, ToggleRow, SectionTitle, Skeleton, F, SecretF, SaveBar, useSection, useToast, usePin, cx, fmtAgo } from "./SettingsKit";
import { useAuth } from "../Shared";

const Grid = ({ children }) => <div className="grid gap-x-5 gap-y-4 md:grid-cols-2">{children}</div>;
const load = (s, h = 420) => (s.items ? null : <Skeleton h={h} />);
const isOn = (v, dflt = true) => (v === "" || v == null ? dflt : String(v).toLowerCase() !== "false");
function testChip(group, configured) {
    const t = group?.test;
    if (!configured) return <Chip tone="muted">Not configured</Chip>;
    if (!t) return <Chip tone="warn">Not tested</Chip>;
    return t.ok ? <Chip tone="ok">Passed</Chip> : <Chip tone="err">Failed</Chip>;
}
const connChip = (group, configured) => (!configured ? <Chip tone="muted">Not configured</Chip> : group?.test?.ok ? <Chip tone="ok">Connected</Chip> : group?.test ? <Chip tone="err">Connection failed</Chip> : <Chip tone="warn">Not tested</Chip>);

/** Run a connection test, show the result, refresh the section. */
function useTester(s) {
    const toast = useToast();
    const [busy, setBusy] = useState(null);
    const run = async (target, candidate, label = target) => {
        setBusy(target);
        try {
            const r = await settingsApi.test(target, candidate);
            toast(r.message || (r.ok ? "Test passed" : "Test failed"), r.ok ? "ok" : "err");
            await s.load();
            return r;
        } catch (e) {
            toast(e.response?.data?.error || e.message, "err");
        } finally {
            setBusy(null);
        }
    };
    return { busy, run };
}

// ─── Email ───────────────────────────────────────────────────────────────────
export function EmailSection() {
    const s = useSection("email");
    const pin = usePin();
    const toast = useToast();
    const { user } = useAuth();
    const t = useTester(s);
    const [sending, setSending] = useState(false);
    const [lastSend, setLastSend] = useState(null);
    if (load(s, 520)) return load(s, 520);
    const g = s.groups.email;
    const configured = !!g?.configured;
    const provider = s.value("EMAIL_PROVIDER") || (s.item("RESEND_API_KEY")?.configured && !s.item("SMTP_HOST")?.configured ? "resend" : "smtp");
    const fields = provider === "resend" ? ["EMAIL_PROVIDER", "RESEND_API_KEY", "RESEND_FROM", "RESEND_ACCOUNT_EMAIL", "EMAIL_FROM_NAME"] : ["EMAIL_PROVIDER", "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "SMTP_FROM", "EMAIL_FROM_NAME", "SMTP_SECURITY"];
    const candidate = () => {
        const v = (k) => (s.draft[k] !== undefined ? s.draft[k] : s.byKey[k]?.value || "");
        return provider === "resend" ? { provider, resendKey: s.draft.RESEND_API_KEY || undefined, from: v("RESEND_FROM"), resendAccountEmail: v("RESEND_ACCOUNT_EMAIL"), fromName: v("EMAIL_FROM_NAME") } : { provider, host: v("SMTP_HOST"), port: v("SMTP_PORT"), user: v("SMTP_USER"), pass: s.draft.SMTP_PASS || undefined, security: v("SMTP_SECURITY"), from: v("SMTP_FROM"), fromName: v("EMAIL_FROM_NAME") };
    };
    const choose = (p) => s.set("EMAIL_PROVIDER", p);
    const testConn = () => t.run("email", candidate());
    const sendTest = async () => {
        setSending(true);
        try {
            const r = await settingsApi.sendTestEmail(user?.email);
            setLastSend(r);
            toast(r.message, r.ok ? "ok" : "err");
            await s.load();
        } catch (e) {
            toast(e.response?.data?.error || e.message, "err");
        } finally {
            setSending(false);
        }
    };
    const remove = async () => {
        try {
            await pin.ask({ always: true, danger: true, title: "Remove email configuration?", description: "Saved email details will be deleted. Until a new provider is added, these stop working:", bullets: ["Email verification", "Password recovery", "Email notifications"], confirmLabel: "Remove Configuration" });
            await pin.guarded(() => settingsApi.remove({ group: "email" }), {});
            toast("Email configuration removed");
            s.reset();
            await s.load();
        } catch (e) {
            if (!e.cancelled) toast(e.response?.data?.error || e.message, "err");
        }
    };
    const toggle = (k, v) => s.save(null, { [k]: v ? "true" : "false" });
    const lastTest = g?.test;
    const sendRes = lastSend || null;
    const features = [
        ["EMAIL_VERIFICATION_ENABLED", "Email verification", "New users confirm their email."],
        ["EMAIL_PASSWORD_RECOVERY_ENABLED", "Password recovery", "Reset links sent by email."],
        ["EMAIL_NOTIFICATIONS_ENABLED", "Email notifications", "Alerts and announcements."],
    ];
    const canRemove = fields.some((k) => s.byKey[k]?.source === "dashboard" || s.byKey[k]?.source === "migrated");
    return (
        <>
            <SectionTitle icon={Mail} title="Email" desc="The provider FLUX uses to send email." right={connChip(g, configured)} />
            <Card title="Email provider" desc="Choose how FLUX sends email." right={configured ? <Chip tone="ok">Configured</Chip> : <Chip tone="muted">Not configured</Chip>}>
                <div className="mb-5 flex gap-3" role="radiogroup" aria-label="Email provider">
                    {[["smtp", "SMTP"], ["resend", "Resend"]].map(([id, label]) => (
                        <button key={id} role="radio" aria-checked={provider === id} disabled={!s.item("EMAIL_PROVIDER")?.editable} onClick={() => choose(id)} className={cx("rounded-xl border px-6 h-10 text-[14px] font-semibold cursor-pointer duration-150 hover:border-base-content/30 transition disabled:opacity-50", provider === id ? "border-primary bg-base-300" : "border-base-content/12 bg-base-100 text-base-content/60")}>
                            {label}
                        </button>
                    ))}
                </div>
                {provider === "smtp" ? (
                    <Grid>
                        <F s={s} k="SMTP_HOST" label="SMTP host" placeholder="smtp.example.com" chip={false} />
                        <F s={s} k="SMTP_PORT" label="SMTP port" chip={false} />
                        <F s={s} k="SMTP_USER" label="SMTP username" chip={false} />
                        <SecretF s={s} k="SMTP_PASS" label="SMTP password" placeholder="Password" />
                        <F s={s} k="SMTP_FROM" label="Sender email" placeholder="no-reply@example.com" chip={false} />
                        <F s={s} k="EMAIL_FROM_NAME" label="Sender name" chip={false} />
                        <F s={s} k="SMTP_SECURITY" label="Connection security" chip={false} options={[{ value: "starttls", label: "TLS (STARTTLS)" }, { value: "ssl", label: "SSL/TLS (implicit)" }, { value: "none", label: "None (not recommended)" }]} />
                    </Grid>
                ) : (
                    <Grid>
                        <SecretF s={s} k="RESEND_API_KEY" label="Resend API key" placeholder="re_…" />
                        <F s={s} k="RESEND_FROM" label="Sender email" placeholder="FLUX <no-reply@example.com>" chip={false} hint="Must use a domain verified in Resend. No domain yet? Use onboarding@resend.dev." />
                        <F s={s} k="RESEND_ACCOUNT_EMAIL" label="Resend account email" placeholder="you@example.com" chip={false} hint="The email you signed in to Resend with. Without a verified domain Resend only delivers to it, so FLUX sends every code there." />
                        <F s={s} k="EMAIL_FROM_NAME" label="Sender name" chip={false} />
                    </Grid>
                )}
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-base-content/8 pt-4">
                    <Btn kind="danger" icon={Trash2} onClick={remove} disabled={!canRemove} title={canRemove ? "" : "Nothing dashboard-managed to remove (environment values are removed in .env or Docker)"}>
                        Remove Configuration
                    </Btn>
                    <div className="flex items-center gap-3">
                        {s.dirty(fields) && <Chip tone="warn">Unsaved changes</Chip>}
                        <Btn disabled={!s.dirty(fields)} onClick={() => s.reset(fields)}>Reset Changes</Btn>
                        <Btn kind="primary" disabled={!s.dirty(fields)} busy={s.saving} onClick={() => s.save(fields)}>Save Changes</Btn>
                    </div>
                </div>
            </Card>
            <div className="mt-5 grid gap-5 lg:grid-cols-2">
                <Card title="Email testing" desc="Test before you rely on email features.">
                    <Row label="Connection status">{connChip(g, configured)}</Row>
                    <Row label="Last test result">{lastTest ? <span className={lastTest.ok ? "" : "text-error"}>{lastTest.ok ? "Passed" : "Failed"} · {fmtAgo(lastTest.at)}</span> : "Never tested"}</Row>
                    <Row label="Last test email">{sendRes ? (sendRes.ok ? `Delivered to ${sendRes.detail?.to || user?.email}` : sendRes.message) : "Not sent in this session"}</Row>
                    {lastTest?.ok && lastTest.detail?.notes?.length > 0 && (
                        <ul className="mt-3 space-y-1.5 rounded-lg bg-warning/10 px-3 py-2.5 text-[12.5px] leading-snug text-warning" aria-label="Deliverability advice">
                            {lastTest.detail.notes.map((n, i) => (
                                <li key={i}>• {n.text}</li>
                            ))}
                        </ul>
                    )}
                    <div className="mt-4 flex gap-3 border-t border-base-content/8 pt-4">
                        <Btn kind="outline" busy={t.busy === "email"} disabled={!configured && !s.dirty(fields)} onClick={testConn}>Test Connection</Btn>
                        <Btn icon={MailIcon} busy={sending} disabled={!configured} onClick={sendTest}>Send Test Email</Btn>
                    </div>
                    <p className="mt-3 text-xs text-base-content/50">Test emails go to your own address ({user?.email}).</p>
                </Card>
                <Card title="Email features" desc="Depend on a working email provider.">
                    {features.map(([k, title, desc]) => (
                        <ToggleRow key={k} title={title} desc={desc} checked={isOn(s.value(k))} disabled={s.saving || !s.item(k)?.editable} note={!configured && k !== "EMAIL_NOTIFICATIONS_ENABLED" ? "Needs an email provider." : undefined} onChange={(v) => toggle(k, v)} />
                    ))}
                </Card>
            </div>
        </>
    );
}

// ─── Metadata ────────────────────────────────────────────────────────────────
/** TMDB accepts either the v3 API key or the v4 read-access token. One box: whichever you paste is stored under the right name. */
function TmdbField({ s }) {
    const a = s.item("TMDB_API_KEY");
    const t = s.item("TMDB_READ_ACCESS_TOKEN");
    const [replacing, setReplacing] = useState(false);
    const [val, setVal] = useState("");
    if (!a || !t) return null;
    const configured = a.configured || t.configured;
    const envManaged = (a.configured && a.source === "env") || (t.configured && t.source === "env");
    const locked = (a.configured && !a.editable) || (t.configured && !t.editable) || (!configured && !a.editable && !t.editable);
    const kind = t.configured ? "read access token" : "API key";
    const showMask = configured && !replacing;
    const apply = (v) => {
        setVal(v);
        const isToken = /^eyJ/.test(v.trim()) || v.trim().length > 60;
        s.set("TMDB_API_KEY", isToken ? "" : v.trim());
        s.set("TMDB_READ_ACCESS_TOKEN", isToken ? v.trim() : "");
    };
    const err = s.errors.TMDB_API_KEY || s.errors.TMDB_READ_ACCESS_TOKEN;
    return (
        <div>
            <div className="mb-1.5 flex min-h-[20px] items-center justify-between gap-3">
                <label htmlFor="f-tmdb" className="text-[13px] font-semibold">API key</label>
                {envManaged && <Chip tone="info">Detected from environment</Chip>}
            </div>
            <div className="flex gap-2.5">
                <input id="f-tmdb" type={showMask ? "text" : "password"} autoComplete="off" disabled={showMask || locked} value={showMask ? `•••••••••••••••• (${kind})` : val} placeholder="Paste your API key or read access token" onChange={(e) => apply(e.target.value)} className={cx("h-11 w-full min-w-0 rounded-[10px] border bg-base-100 px-3.5 text-[14px] outline-none transition-[border-color,box-shadow] duration-150 hover:border-base-content/25 focus:border-primary/70 focus:shadow-[0_0_0_3px] focus:shadow-primary/15 disabled:cursor-not-allowed disabled:opacity-60", err ? "border-error/70" : "border-base-content/10")} />
                {configured && !locked && (
                    <Btn onClick={() => { if (replacing) apply(""); setReplacing(!replacing); }}>{replacing ? "Cancel" : "Replace"}</Btn>
                )}
            </div>
            {err ? <p className="mt-1.5 text-[12px] text-error">{err}</p> : <p className="mt-1.5 text-[12px] text-base-content/50">{locked && envManaged ? "Change it in .env or Docker, or migrate it in Advanced." : configured ? "Stored encrypted. Leave unchanged to keep it." : "Either the v3 API key or the v4 read access token works. Saved keys are encrypted and hidden."}</p>}
        </div>
    );
}

function ProviderCard({ s, t, group, test, name, desc, badge, keys, secretKeys, extra, noTest, locked, single }) {
    const pin = usePin();
    const toast = useToast();
    const g = s.groups[group];
    const configured = !!g?.configured;
    const canRemove = keys.some((k) => ["dashboard", "migrated"].includes(s.byKey[k]?.source));
    const remove = async () => {
        try {
            await pin.ask({ always: true, danger: true, title: `Remove ${name} configuration?`, description: `The saved ${name} credential will be deleted. ${name === "TMDB" ? "Posters and descriptions stop updating until a new key is added." : ""}`, confirmLabel: "Remove Configuration" });
            await pin.guarded(() => settingsApi.remove({ group }), {});
            toast(`${name} configuration removed`);
            s.reset(keys);
            await s.load();
        } catch (e) {
            if (!e.cancelled) toast(e.response?.data?.error || e.message, "err");
        }
    };
    const cand = () => Object.fromEntries(secretKeys.filter((k) => s.draft[k]).map((k) => [k, s.draft[k]]));
    return (
        <Card title={<span className="flex items-center gap-3">{name}{badge && <Chip tone="ok" dot={false}>{badge}</Chip>}</span>} desc={desc} right={connChip(g, configured)}>
            <div className="grid gap-6 md:grid-cols-2">
                <div className="space-y-4">
                    {single === "tmdb" ? <TmdbField s={s} /> : secretKeys.map((k, i) => (
                        <SecretF key={k} s={s} k={k} label={i === 0 ? "API key" : undefined} placeholder="Paste your key" />
                    ))}
                    {extra}
                </div>
                <div>
                    <Row label="Configuration status">{configured ? <Chip tone="ok">Configured</Chip> : <Chip tone="muted">Not configured</Chip>}</Row>
                    <Row label="Connection test">{noTest ? <Chip tone="muted">Not available</Chip> : testChip(g, configured)}</Row>
                    <Row label="Last successful connection">{g?.test?.lastOkAt ? fmtAgo(g.test.lastOkAt) : "Never"}</Row>
                </div>
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-base-content/8 pt-4">
                {canRemove ? <Btn kind="danger" icon={Trash2} onClick={remove}>Remove Configuration</Btn> : <span className="text-sm text-base-content/50">{configured ? "Managed by the server environment." : "Add a key to enable this source."}</span>}
                <div className="flex gap-3">
                    {!noTest && <Btn kind="outline" busy={t.busy === test} disabled={!configured && !secretKeys.some((k) => s.draft[k])} onClick={() => t.run(test, cand())}>Test Connection</Btn>}
                    <Btn kind="primary" disabled={!s.dirty(keys)} busy={s.saving} onClick={() => s.save(keys)}>Save Changes</Btn>
                </div>
            </div>
        </Card>
    );
}
export function MetadataSection() {
    const s = useSection("metadata");
    const t = useTester(s);
    if (load(s, 600)) return load(s, 600);
    const connected = ["tmdb", "omdb"].filter((g) => s.groups[g]?.configured && s.groups[g]?.test?.ok).length;
    return (
        <>
            <SectionTitle icon={Film} title="Metadata" desc="External sources for posters and details." right={<Chip tone={connected ? "ok" : "muted"}>{connected} of 2 connected</Chip>} />
            <div className="space-y-5">
                <ProviderCard s={s} t={t} group="tmdb" test="tmdb" name="TMDB" badge="Recommended" desc="Posters, descriptions, cast and genres." keys={["TMDB_API_KEY", "TMDB_READ_ACCESS_TOKEN"]} secretKeys={["TMDB_API_KEY", "TMDB_READ_ACCESS_TOKEN"]} single="tmdb" />
                <ProviderCard s={s} t={t} group="omdb" test="omdb" name="OMDb" desc="Extra ratings and details." keys={["OMDB_API_KEY"]} secretKeys={["OMDB_API_KEY"]} />
                <Card title="Other providers" desc="Subtitle search, image hosting and video lookups used by existing features.">
                    <div className="space-y-6">
                        {[["subsource", "SUBSOURCE_API", "SubSource", "Subtitle search (applies after a restart)."], ["imgbb", "IMGBB_API_KEY", "ImgBB", "Avatar and image uploads."], ["youtube", "YOUTUBE_API_KEY", "YouTube", "Trailer lookups (applies after a restart)."], ["logodev", "LOGO_DEV_SECRET_KEY", "Logo.dev", "Reserved — not used by this version."]].map(([grp, k, name, desc]) => (
                            <OtherProvider key={k} s={s} group={grp} k={k} name={name} desc={desc} />
                        ))}
                    </div>
                </Card>
            </div>
        </>
    );
}
function OtherProvider({ s, group, k, name, desc }) {
    const pin = usePin();
    const toast = useToast();
    const it = s.item(k);
    const canRemove = ["dashboard", "migrated"].includes(it?.source);
    const remove = async () => {
        try {
            await pin.ask({ always: true, danger: true, title: `Remove ${name} key?`, description: "The saved key will be deleted.", confirmLabel: "Remove Configuration" });
            await pin.guarded(() => settingsApi.remove({ group }), {});
            toast(`${name} key removed`);
            await s.load();
        } catch (e) {
            if (!e.cancelled) toast(e.response?.data?.error || e.message, "err");
        }
    };
    return (
        <div className="grid items-end gap-4 md:grid-cols-[1fr_auto]">
            <div>
                <div className="mb-1 flex items-center gap-2 text-sm font-bold">{name} {it?.configured ? <Chip tone="ok">Configured</Chip> : <Chip tone="muted">{it?.policy === "reserved" ? "Reserved" : "Not configured"}</Chip>}</div>
                <p className="mb-2 text-xs text-base-content/50">{desc}</p>
                <SecretF s={s} k={k} label={`${name} key`} placeholder="Paste your key" />
            </div>
            <div className="flex gap-2">
                {canRemove && <Btn kind="danger" icon={Trash2} onClick={remove}>Remove</Btn>}
                <Btn kind="primary" disabled={!s.dirty([k])} busy={s.saving} onClick={() => s.save([k])}>Save</Btn>
            </div>
        </div>
    );
}

// ─── Authentication ──────────────────────────────────────────────────────────
export function AuthenticationSection() {
    const s = useSection("authentication");
    const pin = usePin();
    const toast = useToast();
    const t = useTester(s);
    const [info, setInfo] = useState(null);
    const [replaceNonce, setReplaceNonce] = useState(0);
    useEffect(() => {
        settingsApi.adminInfo().then(setInfo).catch(() => {});
    }, []);
    if (load(s, 560)) return load(s, 560);
    const g = s.groups.google;
    const configured = !!g?.configured;
    const googleOn = isOn(s.value("AUTH_GOOGLE_LOGIN_ENABLED"));
    const gKeys = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_CALLBACK_URL"];
    const prefKeys = ["AUTH_PASSWORD_LOGIN_ENABLED", "AUTH_GOOGLE_LOGIN_ENABLED", "AUTH_EMAIL_VERIFICATION_REQUIRED", "AUTH_REGISTRATION_ENABLED"];
    const cand = () => ({ GOOGLE_CLIENT_ID: s.draft.GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET: s.draft.GOOGLE_CLIENT_SECRET, GOOGLE_CALLBACK_URL: s.draft.GOOGLE_CALLBACK_URL });
    const toggleProvider = () => s.save(null, { AUTH_GOOGLE_LOGIN_ENABLED: googleOn ? "false" : "true" });
    const prefs = [
        ["AUTH_PASSWORD_LOGIN_ENABLED", "Email and password login", "Classic account sign-in."],
        ["AUTH_GOOGLE_LOGIN_ENABLED", "Google login", "Needs Google OAuth."],
        ["AUTH_EMAIL_VERIFICATION_REQUIRED", "Email verification requirement", "Needs an email provider."],
        ["AUTH_REGISTRATION_ENABLED", "New user registration", "Let people request access."],
    ];
    const testTag = g?.test ? (g.test.ok ? <Chip tone="ok">Passed</Chip> : <Chip tone="err">Failed</Chip>) : <Chip tone="warn">Not tested</Chip>;
    return (
        <>
            <SectionTitle icon={KeyRound} title="Authentication" desc="Sign-in methods and administrator details." right={configured && !g?.test ? <Chip tone="warn">Google not tested</Chip> : null} />
            <Card title="Google OAuth" desc="Let people sign in with a Google account." right={configured ? <Chip tone="ok">Configured</Chip> : <Chip tone="muted">Not configured</Chip>}>
                <Grid>
                    <F s={s} k="GOOGLE_CLIENT_ID" label="Google Client ID" chip={false} placeholder="1234567890-abc.apps.googleusercontent.com" />
                    <SecretF s={s} k="GOOGLE_CLIENT_SECRET" label="Google Client Secret" placeholder="Paste your secret" forceReplace={replaceNonce} />
                    <F s={s} k="GOOGLE_CALLBACK_URL" label="Callback URL" chip={false} className="md:col-span-2" hint="Register this exact address as an authorised redirect URI in Google Cloud." placeholder={`${window.location.origin}/auth/google/callback`} />
                </Grid>
                <div className="mt-5 grid gap-x-10 md:grid-cols-2">
                    <Row label="Provider status">{configured && googleOn ? <Chip tone="ok">Enabled</Chip> : <Chip tone="muted">{configured ? "Disabled" : "Not configured"}</Chip>}</Row>
                    <Row label="Configuration status">{configured ? <Chip tone="ok">Configured</Chip> : <Chip tone="muted">Not configured</Chip>}</Row>
                    <Row label="Connection status">{configured || s.dirty(gKeys) ? testTag : <Chip tone="muted">Not configured</Chip>}</Row>
                </div>
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-base-content/8 pt-4">
                    <Btn kind="danger" disabled={!configured} onClick={toggleProvider} busy={s.saving}>{googleOn ? "Disable Provider" : "Enable Provider"}</Btn>
                    <div className="flex flex-wrap gap-3">
                        <Btn kind="outline" busy={t.busy === "google"} disabled={!configured && !s.dirty(gKeys)} onClick={() => t.run("google", cand())}>Test Configuration</Btn>
                        <Btn disabled={!s.item("GOOGLE_CLIENT_SECRET")?.editable} onClick={() => setReplaceNonce((n) => n + 1)}>Replace Credentials</Btn>
                        <Btn kind="primary" disabled={!s.dirty(gKeys)} busy={s.saving} onClick={() => s.save(gKeys)}>Save Changes</Btn>
                    </div>
                </div>
            </Card>
            <div className="mt-5 grid gap-5 lg:grid-cols-2">
                <Card title="Sign-in preferences" desc="Only options this version supports.">
                    {prefs.map(([k, title, desc]) => (
                        <ToggleRow key={k} title={title} desc={desc} checked={isOn(s.value(k))} disabled={!s.item(k)?.editable} onChange={(v) => s.set(k, v ? "true" : "false")} />
                    ))}
                    <div className="mt-4 flex items-center justify-between border-t border-base-content/8 pt-4">
                        <span className="text-sm text-base-content/55">{s.dirty(prefKeys) ? <Chip tone="warn">Unsaved changes</Chip> : "Applies on next sign-in."}</span>
                        <Btn kind="primary" disabled={!s.dirty(prefKeys)} busy={s.saving} onClick={() => s.save(prefKeys)}>Save Changes</Btn>
                    </div>
                </Card>
                <Card title="Administrator information" desc="Who manages this installation.">
                    <Row label="Initial administrator">{info?.initialAdministrator || "—"}</Row>
                    <Row label="Current administrator">{info?.currentAdministrator || "—"}</Row>
                    <Row label="Role"><Chip tone="red">Administrator</Chip></Row>
                    <Row label="Status"><Chip tone="ok">{info?.status || "Active"}</Chip></Row>
                    <Row label="Email source"><Chip tone={info?.emailManagedByEnvironment ? "info" : "muted"}>{info?.emailSource || "—"}</Chip></Row>
                    <p className="mt-4 rounded-lg bg-base-300 px-4 py-3 text-sm text-base-content/65">Ownership cannot be changed here. A separate secure process handles transfers.</p>
                </Card>
            </div>
        </>
    );
}

// ─── Notifications ───────────────────────────────────────────────────────────
export function NotificationsSection() {
    const s = useSection("notifications");
    const pin = usePin();
    const toast = useToast();
    const fileRef = useRef(null);
    const [fb, setFb] = useState(null);
    const [busy, setBusy] = useState(null);
    const refresh = async () => setFb(await settingsApi.firebase().catch(() => null));
    useEffect(() => {
        refresh();
    }, []);
    if (load(s, 560)) return load(s, 560);
    const configured = !!fb?.configured;
    const upload = async (file) => {
        if (!file) return;
        setBusy("upload");
        try {
            const text = await file.text();
            await pin.guarded(() => settingsApi.uploadFirebase(text), { title: configured ? "Replace the Firebase service account?" : "Add the Firebase service account", description: configured ? "The current credentials are replaced only if the new file passes a live Firebase check." : "The file is checked against Firebase before it is saved.", confirmLabel: "Upload" });
            toast("Firebase configured");
            await refresh();
            await s.load();
        } catch (e) {
            if (!e.cancelled) toast(e.response?.data?.error || e.message, "err");
        } finally {
            setBusy(null);
            if (fileRef.current) fileRef.current.value = "";
        }
    };
    const remove = async () => {
        try {
            await pin.ask({ always: true, danger: true, title: "Remove Firebase configuration?", description: "Push notifications to phones and browsers stop working until a new service account is added.", confirmLabel: "Remove Configuration" });
            await pin.guarded(() => settingsApi.remove({ group: "firebase" }), {});
            toast("Firebase configuration removed");
            await refresh();
            await s.load();
        } catch (e) {
            if (!e.cancelled) toast(e.response?.data?.error || e.message, "err");
        }
    };
    const testNotif = async () => {
        setBusy("test");
        try {
            const c = await settingsApi.test("firebase");
            if (!c.ok) toast(c.message, "err");
            else {
                const r = await settingsApi.testNotification();
                toast(r.message, r.ok ? "ok" : "err");
            }
            await refresh();
        } catch (e) {
            toast(e.response?.data?.error || e.message, "err");
        } finally {
            setBusy(null);
        }
    };
    const dashManaged = fb?.method === "dashboard";
    const prefKeys = ["NOTIFY_NEW_DEVICE_SIGNIN", "NOTIFY_NEW_MEDIA", "NOTIFY_LOW_STORAGE", "NOTIFY_ANNOUNCEMENTS"];
    const prefs = [
        ["NOTIFY_NEW_DEVICE_SIGNIN", "New device sign-in", "Your account signs in somewhere new."],
        ["NOTIFY_LOW_STORAGE", "Low storage warning", "Free space drops below the limit."],
        ["NOTIFY_NEW_MEDIA", "New media available", "New titles finish scanning."],
        ["NOTIFY_ANNOUNCEMENTS", "Administrator announcements", "Messages sent by an admin."],
    ];
    const methodText = { dashboard: "Uploaded in the dashboard", "env-json": "FIREBASE_SERVICE_ACCOUNT_JSON (environment)", "env-path": "FIREBASE_SERVICE_ACCOUNT_PATH (environment)", "env-path-missing": "File path set, but the file is missing" }[fb?.method] || "Not configured";
    return (
        <>
            <SectionTitle icon={Bell} title="Notifications" desc="Push notifications and event preferences." right={configured ? <Chip tone="ok">Configured</Chip> : <Chip tone="muted">Not configured</Chip>} />
            <Card title="Firebase configuration" desc="Push notifications to mobile devices." right={configured ? <Chip tone="ok">Configured</Chip> : <Chip tone="muted">Not configured</Chip>}>
                <div className="grid gap-6 md:grid-cols-[1fr_1fr]">
                    <div>
                        <div className="mb-2 text-sm font-semibold">Firebase project ID</div>
                        <input readOnly disabled value={fb?.projectId || ""} placeholder="Read from the service account" className="w-full h-11 rounded-[10px] border border-base-content/10 bg-base-100 px-3.5 text-[14px] opacity-80" />
                        <p className="mt-1.5 text-xs text-base-content/50">Read from the service-account file; it cannot be edited separately.</p>
                    </div>
                    <div>
                        <Row label="Configuration status">{configured ? <Chip tone="ok">Configured</Chip> : <Chip tone="muted">Not configured</Chip>}</Row>
                        <Row label="Source">{methodText}</Row>
                        <Row label="Last successful test">{s.groups.firebase?.test?.lastOkAt ? fmtAgo(s.groups.firebase.test.lastOkAt) : "Never"}</Row>
                    </div>
                </div>
                <div className="mt-5">
                    <div className="mb-2 text-sm font-semibold">Service account JSON</div>
                    <div className="flex items-center gap-4 rounded-xl border border-dashed border-base-content/20 bg-base-100 p-4">
                        <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-base-300 text-primary"><Upload size={18} /></span>
                        <div className="flex-1">
                            <p className="text-sm font-bold">{fb?.fileName || "No file uploaded"}</p>
                            <p className="text-xs text-base-content/55">{configured ? "Uploaded. The private key is hidden and never shown." : "Upload the JSON key from Firebase → Project settings → Service accounts."}</p>
                        </div>
                        {configured && <Chip tone="ok">Configured</Chip>}
                    </div>
                    {fb?.bothConfigured && <p className="mt-2 text-xs text-warning">{fb.precedence}</p>}
                </div>
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-base-content/8 pt-4">
                    <Btn kind="danger" icon={Trash2} disabled={!dashManaged} onClick={remove} title={dashManaged ? "" : "Configured through the server environment — remove it in .env or Docker"}>Remove Configuration</Btn>
                    <div className="flex gap-3">
                        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
                        <Btn icon={Upload} busy={busy === "upload"} onClick={() => fileRef.current?.click()}>Upload / Replace</Btn>
                        <Btn kind="outline" icon={Bell} busy={busy === "test"} disabled={!configured} onClick={testNotif}>Test Notification</Btn>
                    </div>
                </div>
            </Card>
            <Card title="Notification preferences" desc="Choose which events send a notification." className="mt-5">
                <div className="grid gap-x-10 md:grid-cols-2">
                    {prefs.map(([k, title, desc]) => (
                        <ToggleRow key={k} title={title} desc={desc} checked={isOn(s.value(k))} disabled={!s.item(k)?.editable} onChange={(v) => s.set(k, v ? "true" : "false")} />
                    ))}
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-base-content/8 pt-4">
                    <span className="text-sm text-base-content/55">{s.dirty(prefKeys) ? <Chip tone="warn">Unsaved changes</Chip> : "Saved separately from Firebase."}</span>
                    <Btn kind="primary" disabled={!s.dirty(prefKeys)} busy={s.saving} onClick={() => s.save(prefKeys)}>Save Preferences</Btn>
                </div>
            </Card>
            <Card title="Notification maintenance" desc="How long old data is kept. Applies after a restart." className="mt-5">
                <Grid>
                    <F s={s} k="NOTIFICATION_RETENTION_DAYS" label="Keep read notifications" suffix="days" />
                    <F s={s} k="PUSH_STALE_DEVICE_DAYS" label="Delete inactive devices after" suffix="days" />
                </Grid>
                <div className="mt-5"><SaveBar s={s} keys={["NOTIFICATION_RETENTION_DAYS", "PUSH_STALE_DEVICE_DAYS"]} /></div>
            </Card>
        </>
    );
}
