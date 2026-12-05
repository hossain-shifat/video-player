// web/src/Dashboard/Pages/DashSettings.jsx — Dashboard → Settings (route /dashboard/settings)
// Server configuration, integrations, security and playback behaviour. Administrators only: the route is inside the
// dashboard shell, this page re-checks the role, and every /api/config call is enforced again on the server.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useSearchParams } from "react-router";
import { Search, RefreshCw, Server, Plug, Database, Loader2 } from "lucide-react";
import { useAuth } from "../Shared";
import { settingsApi, clearUnlock } from "../Api/settingsApi";
import { ToastHost, PinProvider, usePin, useToast, DirtyCtx, ConfirmDialog, Chip, Btn, cx, fmtAgo, Skeleton } from "../Components/SettingsKit";
import { RestartCtx, GeneralSection, ServerSection, StreamingSection, StorageSection } from "../Components/SettingsSectionsA";
import { EmailSection, MetadataSection, AuthenticationSection, NotificationsSection } from "../Components/SettingsSectionsB";
import { SecuritySection, AdvancedSection } from "../Components/SettingsSectionsC";
import { getApiBase } from "../../Api/connection";
import { FluxStyles } from "../../Setup/SetupUI";

const TABS = [
    ["general", "General"], ["server", "Server"], ["streaming", "Streaming"], ["storage", "Storage"], ["email", "Email"],
    ["metadata", "Metadata"], ["authentication", "Authentication"], ["notifications", "Notifications"], ["security", "Security"], ["advanced", "Advanced"],
];

function RestartOverlay({ phase }) {
    return (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-6" role="alertdialog" aria-live="assertive" aria-label="Restarting FLUX">
            <div className="max-w-sm rounded-2xl border border-base-content/12 bg-base-200 p-8 text-center">
                <Loader2 size={30} className="mx-auto animate-spin text-primary" />
                <h2 className="mt-4 text-xl font-bold">{phase === "down" ? "Restarting FLUX…" : "Waiting for FLUX to come back…"}</h2>
                <p className="mt-2 text-sm text-base-content/60">This page reloads by itself as soon as the server answers.</p>
            </div>
        </div>
    );
}

function Shell() {
    const toast = useToast();
    const pin = usePin();
    const [params, setParams] = useSearchParams();
    const tab = TABS.some(([id]) => id === params.get("tab")) ? params.get("tab") : "general";
    const [overview, setOverview] = useState(null);
    const [loadErr, setLoadErr] = useState(null);
    const [dirty, setDirty] = useState(false);
    const [pendingTab, setPendingTab] = useState(null);
    const [restarting, setRestarting] = useState(null);
    const [q, setQ] = useState("");
    const [allItems, setAllItems] = useState(null);
    const dirtyRef = useRef(false);
    dirtyRef.current = dirty;

    const loadOverview = useCallback(async () => {
        try {
            setOverview(await settingsApi.overview());
            setLoadErr(null);
        } catch (e) {
            setLoadErr(e.message || "Could not load settings");
        }
    }, []);
    useEffect(() => {
        loadOverview();
        const h = () => loadOverview();
        window.addEventListener("flux:settings-changed", h);
        return () => window.removeEventListener("flux:settings-changed", h);
    }, [loadOverview]);
    useEffect(() => {
        const h = (e) => dirtyRef.current && (e.preventDefault(), (e.returnValue = ""));
        window.addEventListener("beforeunload", h);
        return () => (window.removeEventListener("beforeunload", h), clearUnlock());
    }, []);

    const go = (id) => (dirtyRef.current ? setPendingTab(id) : setParams({ tab: id }, { replace: false }));

    // restart flow (PIN → request → poll /health → reload)
    const restart = useCallback(async () => {
        try {
            await pin.ask({ always: true, title: "Restart FLUX?", description: "Active streams will be interrupted for a few seconds while the server restarts.", confirmLabel: "Restart Server" });
            const r = await pin.guarded(() => settingsApi.restart(), {});
            if (!r.restarting) return toast(r.message || "FLUX cannot restart itself here. Restart the process manually.", "err");
            setRestarting("down");
            const start = Date.now();
            let sawDown = false;
            const poll = async () => {
                try {
                    const res = await fetch(`${getApiBase()}/health`, { cache: "no-store" });
                    if (res.ok && sawDown) return window.location.reload();
                } catch {
                    sawDown = true;
                    setRestarting("up");
                }
                if (Date.now() - start > 120000) return window.location.reload();
                setTimeout(poll, 1500);
            };
            setTimeout(poll, 1200);
        } catch (e) {
            if (!e.cancelled) toast(e.response?.data?.error || e.message, "err");
        }
    }, [pin, toast]);

    // header search across every setting's label / key
    useEffect(() => {
        if (q && !allItems) settingsApi.settings().then((r) => setAllItems(r.items)).catch(() => {});
    }, [q, allItems]);
    const hits = useMemo(() => {
        const t = q.trim().toLowerCase();
        if (!t || !allItems) return [];
        return allItems.filter((i) => i.policy !== "reserved" && (i.label.toLowerCase().includes(t) || i.key.toLowerCase().includes(t))).slice(0, 8);
    }, [q, allItems]);
    const catOf = (c) => (c === "bootstrap" ? "advanced" : c);

    const ov = overview;
    const pending = ov?.pending?.count || 0;
    const dot = (id) => (ov?.tabs?.[id] === "ok" ? "bg-success" : ov?.tabs?.[id] === "attention" ? "bg-warning" : "");
    const stat = (Icon, label, value, tone) => (
        <div className="flex min-w-0 items-center gap-3 rounded-xl border border-base-content/8 bg-base-200 px-4 py-3.5 transition-colors duration-200 hover:border-base-content/15">
            <span className={cx("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-base-300", tone)}><Icon size={17} /></span>
            <div className="min-w-0"><p className="text-[12.5px] leading-tight text-base-content/55">{label}</p><p className="truncate text-[15px] font-bold leading-snug">{value}</p></div>
        </div>
    );
    const Section = { general: GeneralSection, server: ServerSection, streaming: StreamingSection, storage: StorageSection, email: EmailSection, metadata: MetadataSection, authentication: AuthenticationSection, notifications: NotificationsSection, security: SecuritySection, advanced: AdvancedSection }[tab];

    return (
        <RestartCtx.Provider value={restart}>
            <DirtyCtx.Provider value={setDirty}>
                <div className="mx-auto w-full min-w-0 max-w-[1180px]">
                    <FluxStyles />
                    <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                        <div className="min-w-0">
                            <h1 className="text-[24px] font-bold leading-tight">Settings</h1>
                            <p className="mt-1 text-[13.5px] text-base-content/55">Manage your FLUX server configuration, integrations, security, and playback behavior.</p>
                        </div>
                        <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
                            <div className="relative w-full sm:w-[260px]">
                                <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-base-content/45" />
                                <input aria-label="Search settings" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setQ("")} placeholder="Search settings" className="h-10 w-full rounded-[10px] border border-base-content/10 bg-base-200 pl-10 pr-3 text-[13px] outline-none transition-[border-color,box-shadow] hover:border-base-content/25 focus:border-primary/70 focus:shadow-[0_0_0_3px] focus:shadow-primary/15" />
                                {q && (
                                    <ul className="absolute left-0 right-0 top-12 z-30 overflow-hidden rounded-xl border border-base-content/12 bg-base-200 shadow-2xl">
                                        {hits.map((h) => (
                                            <li key={h.key}>
                                                <button className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-base-300" onClick={() => (setQ(""), go(catOf(h.category)))}>
                                                    <span>{h.label}</span><span className="text-xs capitalize text-base-content/45">{catOf(h.category)}</span>
                                                </button>
                                            </li>
                                        ))}
                                        {!hits.length && <li className="px-4 py-3 text-sm text-base-content/50">{allItems ? "No matching setting" : "Searching…"}</li>}
                                    </ul>
                                )}
                            </div>
                            {pending > 0 && <Btn kind="outline" icon={RefreshCw} className="!border-warning/40 !bg-warning/10 !text-warning" onClick={restart}>Restart required</Btn>}
                        </div>
                    </div>

                    {loadErr && (
                        <div className="mb-5 flex items-center justify-between rounded-xl border border-error/30 bg-error/10 px-5 py-4 text-sm">
                            <span>{loadErr}</span><Btn onClick={loadOverview}>Retry</Btn>
                        </div>
                    )}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                        {!ov ? [0, 1, 2, 3].map((i) => <Skeleton key={i} h={82} />) : (
                            <>
                                {stat(Server, "Server", `Online · v${ov.server.version}`, "text-success")}
                                {stat(Plug, "Integrations", `${ov.integrations.configured} of ${ov.integrations.total} configured`, "text-info")}
                                {stat(RefreshCw, "Pending restart", pending ? `${pending} change${pending > 1 ? "s" : ""}` : "None", pending ? "text-warning" : "text-success")}
                                {stat(Database, "Configuration", `Version ${ov.configuration.version} · ${ov.configuration.updatedAt ? (fmtAgo(ov.configuration.updatedAt).startsWith("Today") || fmtAgo(ov.configuration.updatedAt).includes("ago") || fmtAgo(ov.configuration.updatedAt) === "just now" ? "today" : fmtAgo(ov.configuration.updatedAt)) : "—"}`, "text-primary")}
                            </>
                        )}
                    </div>

                    <nav className="-mx-1 mt-4 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:thin] sm:flex-wrap sm:overflow-visible" role="tablist" aria-label="Settings sections">
                        {TABS.map(([id, label]) => (
                            <button key={id} role="tab" aria-selected={tab === id} onClick={() => tab !== id && go(id)} className={cx("inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-[10px] border px-3.5 text-[13px] font-semibold transition-all duration-150 motion-safe:active:scale-[.97] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary", tab === id ? "border-primary bg-primary text-primary-content shadow-md shadow-primary/20" : "border-base-content/10 bg-base-200 text-base-content/75 hover:border-base-content/25 hover:bg-base-300 hover:text-base-content")}>
                                {label}
                                {(tab === id ? true : !!dot(id)) && <span className={cx("h-[7px] w-[7px] rounded-full", tab === id ? "bg-white" : dot(id))} />}
                            </button>
                        ))}
                    </nav>

                    <div key={tab} className="flux-rise mt-5" role="tabpanel">
                        <Section key={tab} overview={ov} />
                    </div>
                </div>
                {pendingTab && <ConfirmDialog title="Discard unsaved changes?" body="You have changes in this section that are not saved. Leaving now will discard them." confirmLabel="Discard and continue" danger onCancel={() => setPendingTab(null)} onConfirm={() => (setDirty(false), dirtyRef.current = false, setParams({ tab: pendingTab }), setPendingTab(null))} />}
                {restarting && <RestartOverlay phase={restarting} />}
            </DirtyCtx.Provider>
        </RestartCtx.Provider>
    );
}

export default function DashSettings() {
    const { user, loading } = useAuth() || {};
    if (loading) return null;
    if (!user) return <Navigate to="/login" replace />;
    if (user.role !== "admin") return <Navigate to="/dashboard" replace />; // the API refuses non-admins too
    return (
        <ToastHost>
            <PinProvider>
                <Shell />
            </PinProvider>
        </ToastHost>
    );
}
