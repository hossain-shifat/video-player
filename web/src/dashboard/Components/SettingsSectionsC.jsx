// web/src/Dashboard/Components/SettingsSectionsC.jsx — Settings tabs: Security (overview + audit log) · Advanced
import { useCallback, useEffect, useMemo, useState } from "react";
import { Lock, Activity, Search, Download, Upload, ShieldCheck, RefreshCw } from "lucide-react";
import { settingsApi } from "../Api/settingsApi";
import { Card, Row, Btn, Chip, SectionTitle, Skeleton, Collapsible, Modal, F, SaveBar, useSection, useToast, usePin, cx, fmtDate, fmtAgo } from "./SettingsKit";

// ─── Security ────────────────────────────────────────────────────────────────
function ChangePinModal({ onClose, onDone }) {
    const toast = useToast();
    const [cur, setCur] = useState("");
    const [n1, setN1] = useState("");
    const [n2, setN2] = useState("");
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState("");
    const digits = (set) => (e) => set(e.target.value.replace(/\D/g, "").slice(0, 6));
    const box = "mt-2 w-full rounded-lg border border-base-content/12 bg-base-100 px-4 py-3 text-[14px] font-normal tracking-[0.4em] outline-none focus:border-primary/70";
    const submit = async (e) => {
        e.preventDefault();
        if (n1 !== n2) return setErr("The new PINs do not match");
        setBusy(true);
        setErr("");
        try {
            await settingsApi.changePin(cur, n1);
            toast("Configuration PIN changed");
            onDone();
        } catch (x) {
            setErr(x.apiCode === "PIN_LOCKED" ? "Too many wrong PINs. Try again later." : x.response?.data?.error || x.message);
        } finally {
            setBusy(false);
        }
    };
    return (
        <Modal onClose={onClose} label="Change PIN">
            <form onSubmit={submit}>
                <h2 className="text-xl font-bold">Change Configuration PIN</h2>
                <p className="mt-1 text-sm text-base-content/60">Enter your current PIN, then choose a new 6-digit PIN.</p>
                <div className="mt-5 space-y-4">
                    <label className="block text-sm font-semibold">Current PIN<input type="password" inputMode="numeric" autoFocus autoComplete="off" value={cur} onChange={digits(setCur)} className={box} /></label>
                    <label className="block text-sm font-semibold">New PIN<input type="password" inputMode="numeric" autoComplete="off" value={n1} onChange={digits(setN1)} className={box} /></label>
                    <label className="block text-sm font-semibold">Confirm new PIN<input type="password" inputMode="numeric" autoComplete="off" value={n2} onChange={digits(setN2)} className={box} /></label>
                </div>
                {err && <p className="mt-3 text-sm text-error" role="alert">{err}</p>}
                <div className="mt-6 flex justify-end gap-3">
                    <Btn onClick={onClose}>Cancel</Btn>
                    <Btn type="submit" kind="primary" busy={busy} disabled={cur.length !== 6 || n1.length !== 6 || n2.length !== 6}>Change PIN</Btn>
                </div>
            </form>
        </Modal>
    );
}

const CATS = [["", "All categories"], ["general", "General"], ["server", "Server"], ["streaming", "Streaming"], ["storage", "Storage"], ["email", "Email"], ["metadata", "Metadata"], ["authentication", "Authentication"], ["notifications", "Notifications"], ["security", "Security"], ["advanced", "Advanced"]];
const catLabel = (c) => CATS.find((x) => x[0] === c)?.[1] || c;

function AuditLog() {
    const [q, setQ] = useState("");
    const [category, setCategory] = useState("");
    const [result, setResult] = useState("");
    const [days, setDays] = useState("30");
    const [page, setPage] = useState(1);
    const [data, setData] = useState(null);
    const [error, setError] = useState("");
    const size = 8;
    useEffect(() => {
        let alive = true;
        const t = setTimeout(() => {
            settingsApi.audit({ q, category, result, days, page, pageSize: size }).then((r) => alive && (setData(r), setError(""))).catch((e) => alive && setError(e.message));
        }, q ? 250 : 0);
        return () => ((alive = false), clearTimeout(t));
    }, [q, category, result, days, page]);
    useEffect(() => setPage(1), [q, category, result, days]);
    const sel = "rounded-lg border border-base-content/10 bg-base-100 px-4 py-3 text-sm outline-none focus:border-primary/70";
    const from = data && data.total ? (data.page - 1) * size + 1 : 0;
    const to = data ? Math.min(data.total, data.page * size) : 0;
    return (
        <Card title="Configuration audit log" desc="Never records passwords, keys, tokens or private keys.">
            <div className="flex flex-wrap gap-3">
                <div className="relative min-w-[220px] flex-1">
                    <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-base-content/45" />
                    <input aria-label="Search actions" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search actions" className={cx(sel, "w-full pl-11")} />
                </div>
                <select aria-label="Category" className={sel} value={category} onChange={(e) => setCategory(e.target.value)}>{CATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                <select aria-label="Result" className={sel} value={result} onChange={(e) => setResult(e.target.value)}><option value="">All results</option><option value="success">Success</option><option value="failed">Failed</option></select>
                <select aria-label="Period" className={sel} value={days} onChange={(e) => setDays(e.target.value)}><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last year</option></select>
            </div>
            {error && <p className="mt-4 text-sm text-error">{error}</p>}
            <div className="mt-4 overflow-x-auto">
                <table className="w-full text-sm">
                    <thead><tr className="border-b border-base-content/8 text-left text-xs uppercase tracking-wider text-base-content/50"><th className="py-3 font-semibold">Sl.</th><th className="font-semibold">Date and time</th><th className="font-semibold">Administrator</th><th className="font-semibold">Category</th><th className="font-semibold">Action</th><th className="font-semibold">Result</th></tr></thead>
                    <tbody>
                        {!data && <tr><td colSpan={6} className="py-8 text-center text-base-content/50">Loading…</td></tr>}
                        {data?.entries.map((e, i) => (
                            <tr key={e.id} className="border-b border-base-content/6">
                                <td className="py-3.5 text-base-content/55">{String((data.page - 1) * size + i + 1).padStart(2, "0")}</td>
                                <td>{fmtDate(e.at)}</td><td>{e.administrator}</td><td>{catLabel(e.category)}</td><td>{e.action}</td>
                                <td><Chip tone={e.result === "failed" ? "err" : "ok"}>{e.result === "failed" ? "Failed" : "Success"}</Chip></td>
                            </tr>
                        ))}
                        {data && !data.entries.length && <tr><td colSpan={6} className="py-8 text-center text-base-content/50">No entries match.</td></tr>}
                    </tbody>
                </table>
            </div>
            <div className="mt-4 flex items-center justify-between">
                <span className="text-sm text-base-content/55">Showing {from} to {to} of {data?.total ?? 0} entries</span>
                <div className="flex gap-3">
                    <Btn disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Btn>
                    <Btn disabled={!data || to >= data.total} onClick={() => setPage((p) => p + 1)}>Next</Btn>
                </div>
            </div>
        </Card>
    );
}

export function SecuritySection() {
    const pin = usePin();
    const toast = useToast();
    const [tab, setTab] = useState("overview");
    const [sec, setSec] = useState(null);
    const [changing, setChanging] = useState(false);
    const load = useCallback(() => settingsApi.security().then(setSec).catch((e) => toast(e.message, "err")), [toast]);
    useEffect(() => {
        load();
    }, [load]);
    if (!sec) return <Skeleton h={520} />;
    const setPin = async () => {
        try {
            await pin.ask({ always: true, createPin: true, title: "Create a Configuration PIN" });
            toast("Configuration PIN created");
            load();
        } catch (e) {
            if (!e.cancelled) toast(e.message, "err");
        }
    };
    const protectedOk = sec.pin.set && sec.encryption.enabled && sec.encryption.masterKeyOk;
    return (
        <>
            <SectionTitle icon={Lock} title="Security" desc="PIN, encryption, access rules and audit history." right={<Chip tone={protectedOk ? "ok" : "warn"}>{protectedOk ? "Protected" : "Needs attention"}</Chip>} />
            <div className="mb-5 flex gap-3" role="tablist">
                {[["overview", "Overview"], ["audit", "Audit log"]].map(([id, label]) => (
                    <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={cx("rounded-xl border px-6 h-10 text-[14px] font-semibold cursor-pointer duration-150 hover:border-base-content/30 transition", tab === id ? "border-primary bg-base-300" : "border-base-content/12 bg-base-200 text-base-content/60")}>{label}</button>
                ))}
            </div>
            {tab === "audit" ? (
                <AuditLog />
            ) : (
                <div className="grid gap-5 lg:grid-cols-2">
                    <Card title="Configuration PIN" desc="Required before changing sensitive credentials." right={<Chip tone={sec.pin.set ? "ok" : "warn"}>{sec.pin.set ? "Configured" : "Not set"}</Chip>}>
                        <Row label="PIN status"><Chip tone={sec.pin.set ? "ok" : "warn"}>{sec.pin.set ? "Configured" : "Not set"}</Chip></Row>
                        <Row label="Last changed">{sec.pin.changedAt ? new Date(sec.pin.changedAt).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }) : "Never"}</Row>
                        <Row label="PIN protection"><Chip tone={sec.pin.locked ? "err" : sec.pin.set ? "ok" : "muted"}>{sec.pin.locked ? "Temporarily locked" : sec.pin.set ? "Active" : "Inactive"}</Chip></Row>
                        <div className="mt-4 flex items-center justify-between border-t border-base-content/8 pt-4">
                            <span className="text-sm text-base-content/55">Argon2id hash. Never shown.</span>
                            {sec.pin.set ? <Btn kind="primary" icon={ShieldCheck} onClick={() => setChanging(true)}>Change PIN</Btn> : <Btn kind="primary" onClick={setPin}>Set PIN</Btn>}
                        </div>
                    </Card>
                    <Card title="Secret encryption" desc="How stored credentials are protected.">
                        <Row label="Secret encryption"><Chip tone={sec.encryption.enabled ? "ok" : "err"}>{sec.encryption.enabled ? "Enabled" : "Unavailable"}</Chip></Row>
                        <Row label="Algorithm">{sec.encryption.algorithm}</Row>
                        <Row label="Secret storage"><Chip tone={sec.encryption.storage === "Healthy" ? "ok" : "err"}>{sec.encryption.storage}</Chip></Row>
                        <Row label="Master key"><Chip tone={sec.encryption.masterKeyOk ? "ok" : "err"}>{sec.encryption.masterKey}</Chip></Row>
                        <p className="mt-4 border-t border-base-content/8 pt-4 text-sm text-base-content/55">Credentials cannot be read back in plain text.</p>
                    </Card>
                    <Card title="Configuration access" desc="Who can change settings and how.">
                        <Row label="Administrator-only access"><Chip tone="ok">Enforced</Chip></Row>
                        <Row label="Configuration PIN protection"><Chip tone={sec.access.pinRequired ? "ok" : "warn"}>{sec.access.pinRequired ? "Required" : "Not set"}</Chip></Row>
                        <Row label="Recent authentication"><Chip tone="ok">Required</Chip></Row>
                        <Row label="Failed-attempt protection"><Chip tone="ok">Locks after {sec.access.lockAfter} tries</Chip></Row>
                        <Row label="Sign-in signing secret"><Chip tone={sec.jwt.configured ? "ok" : "warn"}>{sec.jwt.configured ? sec.jwt.source : "Using the development default"}</Chip></Row>
                    </Card>
                    <Card title="Recovery information" desc="If the PIN or encryption key is lost.">
                        <p className="text-[14px] leading-relaxed text-base-content/75">There is no public reset option. Recovery needs the server owner and runs from the server itself through a controlled administrator process. Keep your PIN and master key backed up safely.</p>
                        <p className="mt-3 rounded-lg bg-base-300 px-4 py-3 font-mono text-xs text-base-content/70">node scripts/configAdmin.js reset-pin</p>
                        <p className="mt-3 flex items-center gap-2 rounded-lg bg-base-300 px-4 py-3 text-sm text-base-content/70"><Lock size={15} /> Nobody can reset a PIN for you remotely.</p>
                    </Card>
                </div>
            )}
            {changing && <ChangePinModal onClose={() => setChanging(false)} onDone={() => (setChanging(false), load())} />}
        </>
    );
}

// ─── Advanced ────────────────────────────────────────────────────────────────
const SRC = { env: ["info", "Managed by Environment"], dashboard: ["red", "Dashboard-managed"], migrated: ["red", "Dashboard-managed"], generated: ["ok", "Generated by FLUX"], default: ["muted", "Default value"], none: ["muted", "Not configured"] };

export function AdvancedSection({ overview }) {
    const s = useSection("advanced");
    const pin = usePin();
    const toast = useToast();
    const [all, setAll] = useState(null);
    const [diag, setDiag] = useState(null);
    const [running, setRunning] = useState(false);
    const [migrating, setMigrating] = useState(false);
    const [report, setReport] = useState(null);
    const [filter, setFilter] = useState("");
    const [showAll, setShowAll] = useState(false);
    const [imp, setImp] = useState(null);
    const reload = useCallback(async () => {
        const [a, d] = await Promise.all([settingsApi.settings(), settingsApi.diagnostics()]);
        setAll(a.items);
        setDiag(d);
    }, []);
    useEffect(() => {
        reload().catch((e) => toast(e.message, "err"));
    }, [reload, toast]);
    const rows = useMemo(() => {
        if (!all) return [];
        const q = filter.trim().toLowerCase();
        return all.filter((i) => (showAll || i.configured || i.envPresent || i.source === "default") && (!q || i.label.toLowerCase().includes(q) || i.key.toLowerCase().includes(q)));
    }, [all, filter, showAll]);
    if (!s.items || !all) return <Skeleton h={560} />;
    const pending = overview?.pending?.count || 0;
    const migrate = async () => {
        setMigrating(true);
        try {
            await pin.ask({ always: true, title: "Migrate environment settings", description: "Eligible values from .env / Docker are copied into encrypted storage. Your .env is never changed. Startup settings (port, database, signing secret, administrator email) stay in the environment.", confirmLabel: "Migrate" });
            const r = await pin.guarded(() => settingsApi.migrate(), {});
            setReport(r.report.filter((x) => x.status !== "missing"));
            toast(`Migration finished: ${r.report.filter((x) => x.status === "migrated").length} moved`);
            await reload();
            window.dispatchEvent(new CustomEvent("flux:settings-changed"));
        } catch (e) {
            if (!e.cancelled) toast(e.response?.data?.error || e.message, "err");
        } finally {
            setMigrating(false);
        }
    };
    const runDiag = async () => {
        setRunning(true);
        try {
            setDiag(await settingsApi.runDiagnostics());
        } catch (e) {
            toast(e.message, "err");
        } finally {
            setRunning(false);
        }
    };
    const exportAll = async () => {
        try {
            const r = await settingsApi.exportSettings();
            const url = URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: "application/json" }));
            const a = Object.assign(document.createElement("a"), { href: url, download: "flux-settings.json" });
            a.click();
            URL.revokeObjectURL(url);
            toast("Settings exported (credentials are never included)");
        } catch (e) {
            toast(e.message, "err");
        }
    };
    const pickImport = async (file) => {
        if (!file) return;
        try {
            const j = JSON.parse(await file.text());
            if (j.format !== "flux-settings" || typeof j.settings !== "object") throw new Error("Not a FLUX settings file");
            setImp({ name: file.name, settings: j.settings });
        } catch (e) {
            toast(e.message, "err");
        }
    };
    const applyImport = async () => {
        try {
            const r = await pin.guarded(() => settingsApi.importSettings(imp.settings), { title: "Import settings", description: `${Object.keys(imp.settings).length} setting(s) from ${imp.name} will be applied. Credentials in the file are ignored.`, confirmLabel: "Import" });
            toast(`Imported ${r.changed.length} setting(s)${r.skipped?.length ? `, skipped ${r.skipped.length}` : ""}`);
            setImp(null);
            await reload();
            window.dispatchEvent(new CustomEvent("flux:settings-changed"));
        } catch (e) {
            if (!e.cancelled) toast(e.response?.data?.fields ? "Some imported values are invalid: " + Object.keys(e.response.data.fields).join(", ") : e.response?.data?.error || e.message, "err");
        }
    };
    const display = (i) => (i.secret ? (i.configured ? "••••••••" : "Not configured") : i.configured ? String(i.value) : i.value ? String(i.value) : "Not configured");
    return (
        <>
            <SectionTitle icon={Activity} title="Advanced" desc="Configuration sources, diagnostics and import / export." />
            <Card title="Configuration source" desc="Where each setting comes from. Environment values always win." right={<Btn icon={RefreshCw} busy={migrating} onClick={migrate}>Migrate environment settings</Btn>}>
                <div className="mb-4 flex flex-wrap items-center gap-3">
                    <div className="relative min-w-[220px] flex-1"><Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-base-content/45" /><input aria-label="Filter settings" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter settings" className="w-full rounded-lg border border-base-content/10 bg-base-100 py-2.5 pl-11 pr-4 text-sm outline-none focus:border-primary/70" /></div>
                    <label className="flex items-center gap-2 text-sm text-base-content/70"><input type="checkbox" className="checkbox checkbox-sm" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show unset settings</label>
                </div>
                <div className="max-h-[420px] overflow-auto">
                    <table className="w-full text-sm">
                        <thead className="sticky top-0 bg-base-200"><tr className="border-b border-base-content/8 text-left text-xs uppercase tracking-wider text-base-content/50"><th className="py-3 font-semibold">Setting</th><th className="font-semibold">Value</th><th className="font-semibold">Source</th><th className="font-semibold">Note</th></tr></thead>
                        <tbody>
                            {rows.map((i) => {
                                const [tone, label] = SRC[i.source] || SRC.none;
                                return (
                                    <tr key={i.key} className="border-b border-base-content/6">
                                        <td className="py-3.5 pr-3 font-semibold">{i.label}<span className="block font-mono text-[11px] font-normal text-base-content/40">{i.key}</span></td>
                                        <td className="max-w-[260px] truncate pr-3 font-mono text-[13px]">{display(i)}</td>
                                        <td className="pr-3"><Chip tone={tone}>{label}</Chip></td>
                                        <td className="text-base-content/60">{i.note}</td>
                                    </tr>
                                );
                            })}
                            {!rows.length && <tr><td colSpan={4} className="py-8 text-center text-base-content/50">No settings match.</td></tr>}
                        </tbody>
                    </table>
                </div>
                <p className="mt-4 border-t border-base-content/8 pt-4 text-sm text-base-content/55">Environment variables take precedence over dashboard values. A value migrated to the dashboard is used only while the environment value is unchanged.</p>
                {report && (
                    <div className="mt-4 rounded-xl border border-base-content/10 bg-base-300/50 p-4">
                        <p className="mb-2 text-sm font-bold">Migration report</p>
                        <ul className="grid gap-x-8 gap-y-1 text-sm md:grid-cols-2">
                            {report.map((r) => (
                                <li key={r.key} className="flex items-center justify-between gap-3"><span className="font-mono text-xs">{r.key}</span><Chip tone={r.status === "migrated" ? "ok" : r.status === "failed" || r.status === "invalid" ? "err" : r.status === "restart-required" ? "warn" : "muted"}>{{ migrated: "Successfully migrated", "already-configured": "Already configured", "env-managed": "Environment-managed", invalid: "Invalid", failed: "Migration failed", "restart-required": "Restart required" }[r.status] || r.status}</Chip></li>
                            ))}
                        </ul>
                    </div>
                )}
            </Card>
            <div className="mt-5 grid gap-5 lg:grid-cols-2">
                <Collapsible title="Runtime behavior" desc="Reload and restart status." open>
                    <Row label="Configuration reload"><Chip tone="ok">Idle</Chip></Row>
                    <Row label="Runtime configuration"><Chip tone={diag?.passed ? "ok" : "err"}>{diag?.passed ? "Valid" : "Needs attention"}</Chip></Row>
                    <Row label="Waiting for restart"><Chip tone={pending ? "warn" : "ok"}>{pending ? `${pending} setting${pending > 1 ? "s" : ""}` : "None"}</Chip></Row>
                    <div className="mt-5 grid gap-4">
                        <F s={s} k="JWT_EXPIRES_IN" label="Access token lifetime" hint='e.g. 15m, 1h. Existing sessions keep working.' />
                        <F s={s} k="REFRESH_TOKEN_EXPIRES_IN" label="Refresh token lifetime" hint="e.g. 30d" />
                    </div>
                    <div className="mt-4"><SaveBar s={s} keys={["JWT_EXPIRES_IN", "REFRESH_TOKEN_EXPIRES_IN"]} /></div>
                </Collapsible>
                <Collapsible title="Diagnostics" desc="Safe to share. Credentials are redacted." open>
                    <Row label="Configuration validation"><Chip tone={diag?.passed ? "ok" : "err"}>{diag?.passed ? "Passed" : "Problems found"}</Chip></Row>
                    <Row label="Configuration version">{diag?.version}</Row>
                    <Row label="Last update">{diag?.lastUpdate ? fmtDate(diag.lastUpdate) : "—"}</Row>
                    {diag?.checks && diag.checks.map((c) => <Row key={c.name} label={c.name}><Chip tone={c.ok ? "ok" : "warn"}>{c.ok ? "OK" : "Check"}</Chip></Row>)}
                    {diag?.problems?.length > 0 && (
                        <ul className="mt-3 space-y-1.5 text-sm">
                            {diag.problems.map((p, i) => <li key={i} className={p.level === "error" ? "text-error" : p.level === "warn" ? "text-warning" : "text-base-content/60"}>• {p.message}</li>)}
                        </ul>
                    )}
                    <div className="mt-4"><Btn kind="outline" icon={RefreshCw} busy={running} onClick={runDiag}>Run Diagnostics</Btn></div>
                </Collapsible>
            </div>
            <div className="mt-5">
                <Collapsible title="Import / Export" desc="Export non-secret settings. Credentials are never exported.">
                    <div className="flex flex-wrap items-center gap-3">
                        <Btn icon={Download} onClick={exportAll}>Export settings</Btn>
                        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-base-content/12 bg-base-100 px-4 py-2.5 text-sm font-bold hover:bg-base-300"><Upload size={15} /> Choose file to import<input type="file" accept="application/json,.json" className="hidden" onChange={(e) => (pickImport(e.target.files?.[0]), (e.target.value = ""))} /></label>
                    </div>
                    {imp && (
                        <div className="mt-4 rounded-xl border border-base-content/10 bg-base-300/50 p-4">
                            <p className="text-sm"><b>{imp.name}</b> — {Object.keys(imp.settings).length} setting(s) ready to import.</p>
                            <div className="mt-3 flex gap-3"><Btn kind="primary" onClick={applyImport}>Import</Btn><Btn onClick={() => setImp(null)}>Discard</Btn></div>
                        </div>
                    )}
                </Collapsible>
            </div>
        </>
    );
}
