// web/src/Dashboard/Components/SettingsSectionsA.jsx — Settings tabs: General · Server · Streaming · Storage
import { createContext, useContext, useEffect, useMemo, useState, useCallback } from "react";
import { Settings2, Server as ServerIcon, Cpu, Database, RefreshCw, Trash2, Wifi } from "lucide-react";
import { settingsApi } from "../Api/settingsApi";
import { Card, Row, Btn, Chip, Toggle, ToggleRow, SectionTitle, Banner, Skeleton, Collapsible, ConfirmDialog, F, SaveBar, useSection, useToast, usePin, cx, fmtBytes, fmtAgo, fmtDate, fmtUptime } from "./SettingsKit";
import { getConnection, verifyConnection, getApiBase } from "../../Api/connection";

// The shell provides this so any section can start a server restart through the same PIN + progress flow.
export const RestartCtx = createContext(() => {});
export const useRestart = () => useContext(RestartCtx);

const LANGS = [
    ["en-US", "English"], ["bn-BD", "Bengali"], ["hi-IN", "Hindi"], ["ur-PK", "Urdu"], ["ar-SA", "Arabic"], ["es-ES", "Spanish"], ["fr-FR", "French"], ["de-DE", "German"], ["pt-BR", "Portuguese"], ["it-IT", "Italian"], ["ru-RU", "Russian"], ["tr-TR", "Turkish"], ["id-ID", "Indonesian"], ["ja-JP", "Japanese"], ["ko-KR", "Korean"], ["zh-CN", "Chinese"],
].map(([value, label]) => ({ value, label: `${label} (${value})` }));
function tzOptions() {
    let zones = [];
    try {
        zones = Intl.supportedValuesOf("timeZone");
    } catch {
        zones = ["UTC", "Asia/Dhaka", "Europe/London", "America/New_York"];
    }
    const off = (z) => {
        try {
            const p = new Intl.DateTimeFormat("en-US", { timeZone: z, timeZoneName: "shortOffset" }).formatToParts(new Date()).find((x) => x.type === "timeZoneName")?.value || "";
            return p.replace("GMT", "UTC") || "UTC";
        } catch {
            return "";
        }
    };
    return zones.map((z) => ({ value: z, label: `${z} (${off(z)})` }));
}

const Grid = ({ children, cols = 2 }) => <div className={cx("grid gap-x-5 gap-y-4", cols === 2 ? "md:grid-cols-2" : "")}>{children}</div>;
const ErrorBox = ({ s }) => (s.loadError ? <Banner tone="err" title="Could not load these settings" action={<Btn onClick={s.load}>Retry</Btn>}>{s.loadError}</Banner> : null);

// ─── General ─────────────────────────────────────────────────────────────────
export function GeneralSection({ overview }) {
    const s = useSection("general");
    const tz = useMemo(tzOptions, []);
    if (!s.items) return s.loadError ? <ErrorBox s={s} /> : <Skeleton h={420} />;
    const inst = overview?.install;
    return (
        <>
            <SectionTitle icon={Settings2} title="General" desc="Application name, language and installation details." />
            <Card title="Application information" desc="Shown across the FLUX app.">
                <Grid>
                    <F s={s} k="SERVER_NAME" label="Server name" hint="Used as the display name everywhere." chip={false} />
                    <F s={s} k="SERVER_BASE_URL" label="Public server URL" hint="Leave empty for local network only." placeholder="https://flux.example.com" chip={false} />
                    <F s={s} k="SERVER_DESCRIPTION" label="Server description" className="md:col-span-2" chip={false} placeholder="A short line about this server" />
                    <F s={s} k="TMDB_LANGUAGE" label="Default language" options={LANGS} chip={false} hint="Language of titles and descriptions fetched for your library." />
                    <F s={s} k="EMAIL_TIMEZONE" label="Timezone" options={tz} chip={false} hint="Used for dates in emails." placeholder="Server default" />
                </Grid>
                <div className="mt-5">
                    <SaveBar s={s} />
                </div>
            </Card>
            <Card title="Installation information" desc="Read-only details about this installation." className="mt-5">
                <div className="grid gap-x-10 md:grid-cols-2">
                    <Row label="FLUX version">v{overview?.server?.version}</Row>
                    <Row label="Installation status">
                        <Chip tone={inst?.status === "complete" ? "ok" : "warn"}>{inst?.status === "complete" ? "Completed" : "Incomplete"}</Chip>
                    </Row>
                    <Row label="Installation date">{fmtDate(inst?.completedAt)}</Row>
                    <Row label="Configuration version">{overview?.configuration?.version}</Row>
                    <Row label="Installation type">{inst?.legacy ? "Existing installation (adopted)" : "Installed with the setup wizard"}</Row>
                    <Row label="Secret storage">{overview?.store?.ready ? "Encrypted (AES-256-GCM)" : "Unavailable"}</Row>
                </div>
            </Card>
        </>
    );
}

// ─── Server ──────────────────────────────────────────────────────────────────
export function ServerSection({ overview }) {
    const s = useSection("server");
    const restart = useRestart();
    const [info, setInfo] = useState(null);
    const [conn, setConn] = useState(getConnection());
    const [checking, setChecking] = useState(false);
    const [steps, setSteps] = useState(null);
    const toast = useToast();
    useEffect(() => {
        settingsApi.server().then(setInfo).catch(() => {});
    }, [s.items]);
    if (!s.items) return s.loadError ? <ErrorBox s={s} /> : <Skeleton h={420} />;
    const pending = info?.pending || [];
    const recheck = async () => {
        setChecking(true);
        const r = await verifyConnection();
        setSteps(r.steps);
        setConn(getConnection());
        setChecking(false);
        toast(r.ok ? "Connected to the FLUX server" : "Connection problem — see the details", r.ok ? "ok" : "err");
    };
    const waiting = s.dirtyKeys.length;
    return (
        <>
            <SectionTitle icon={ServerIcon} title="Server" desc="Network, runtime and restart behavior." right={pending.length > 0 && <Chip tone="warn">Restart required</Chip>} />
            {pending.length > 0 && (
                <Banner title="Restart required" action={<Btn kind="danger" icon={RefreshCw} onClick={restart}>Restart Server</Btn>}>
                    {pending.map((p) => p.label).join(", ")} {pending.length > 1 ? "were" : "was"} changed. Restart FLUX to apply {pending.length > 1 ? "them" : "it"}.
                </Banner>
            )}
            <Card title="Network configuration" desc="Where FLUX listens for connections. Tags show when a change takes effect.">
                <Grid>
                    <F s={s} k="SERVER_HOST" label="Server hostname" placeholder="0.0.0.0" />
                    <F s={s} k="PORT" label="Server port" hint="Changing the port needs a restart." />
                    <F s={s} k="SERVER_BASE_URL" label="Public URL" placeholder="https://flux.example.com" />
                    <div>
                        <div className="mb-2 text-sm font-semibold">Detected local network address</div>
                        <input disabled value={info?.detectedAddress || "Not detected"} className="w-full h-11 rounded-[10px] border border-base-content/10 bg-base-100 px-3.5 text-[14px] opacity-70" readOnly />
                        <p className="mt-1.5 text-xs text-base-content/50">Detected automatically. Cannot be edited.</p>
                    </div>
                    <F s={s} k="ALLOWED_ORIGINS" label="Allowed origins" className="md:col-span-2" textarea placeholder="http://localhost:5173, https://flux.example.com" hint="Extra browser addresses allowed to call the API. This server's own addresses are always allowed automatically." />
                </Grid>
                <div className="mt-5">
                    <SaveBar s={s} note={waiting ? `${waiting} change${waiting > 1 ? "s are" : " is"} waiting to apply.` : pending.length ? `${pending.length} change${pending.length > 1 ? "s are" : " is"} waiting for a restart.` : ""} />
                </div>
            </Card>
            <div className="mt-5 grid gap-5 lg:grid-cols-2">
                <Card title="Server information" desc="Live status of the running server.">
                    <Row label="Server status">
                        <Chip tone={info ? "ok" : "muted"}>{info ? "Online" : "Checking…"}</Chip>
                    </Row>
                    <Row label="Server uptime">{info ? fmtUptime(info.uptimeSec) : "—"}</Row>
                    <Row label="FLUX version">v{info?.version || overview?.server?.version}</Row>
                    <Row label="Runtime">{info?.node}</Row>
                    <Row label="Platform">{info?.platform}</Row>
                    <Row label="Listening on">{info ? `${info.listening.host}:${info.listening.port}` : "—"}</Row>
                    <Row label="Restart method">{info ? { supervisor: "Supervisor", container: "Container restart policy", manual: "Manual" }[info.restartMode] : "—"}</Row>
                </Card>
                <Card title="Frontend connection" desc="How this browser reaches the server — discovered automatically." right={<Chip tone={conn.status === "connected" ? "ok" : conn.status === "error" ? "err" : "warn"}>{conn.status === "connected" ? "Connected" : conn.status === "error" ? "Problem" : "Connecting"}</Chip>}>
                    <Row label="Backend address">{getApiBase() || "Same address as this page"}</Row>
                    <Row label="Found via">{{ "same-origin": "Same origin / proxy", remembered: "Remembered", "page-host": "Page host + API port", "VITE_API_URL": "VITE_API_URL", initial: "Initial" }[conn.via] || conn.via}</Row>
                    <Row label="API version">{conn.apiVersion != null ? `v${conn.apiVersion}` : "—"}</Row>
                    {steps && (
                        <ul className="mt-3 space-y-1.5 text-sm" aria-label="Connection checks">
                            {steps.map((x) => (
                                <li key={x.name} className={x.ok ? "text-success" : "text-error"}>
                                    {x.ok ? "✓" : "✗"} {x.name} — <span className="text-base-content/65">{x.detail}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                    <div className="mt-4">
                        <Btn icon={Wifi} busy={checking} onClick={recheck}>Re-check connection</Btn>
                    </div>
                </Card>
            </div>
        </>
    );
}

// ─── Streaming ───────────────────────────────────────────────────────────────
export function StreamingSection() {
    const s = useSection("streaming");
    const toast = useToast();
    const [info, setInfo] = useState(null);
    const [testing, setTesting] = useState(false);
    const [probing, setProbing] = useState(false);
    const [opts, setOpts] = useState(null);
    useEffect(() => {
        settingsApi.streaming().then((r) => (setInfo(r), setOpts(r.hardware.options))).catch(() => {});
    }, []);
    if (!s.items) return s.loadError ? <ErrorBox s={s} /> : <Skeleton h={520} />;
    const selected = s.value("HWACCEL") || info?.hardware?.active || "";
    const testFfmpeg = async () => {
        setTesting(true);
        try {
            const r = await settingsApi.test("ffmpeg");
            toast(r.message, r.ok ? "ok" : "err");
            setInfo(await settingsApi.streaming());
        } catch (e) {
            toast(e.message, "err");
        } finally {
            setTesting(false);
        }
    };
    const probe = async () => {
        setProbing(true);
        try {
            const r = await settingsApi.probeHardware();
            setOpts(r.options);
            toast("Hardware scan finished");
        } catch (e) {
            toast(e.message, "err");
        } finally {
            setProbing(false);
        }
    };
    const ff = info?.ffmpeg;
    const hwKeys = ["HWACCEL", "TRANSCODE_PREFERENCE", "HLS_SEGMENT_DURATION", "HLS_TEMP_DIR", "MAX_SESSIONS", "PREFER_DIRECT_PLAY"];
    const advKeys = ["MAX_TEMP_MB", "SESSION_TIMEOUT_MS", "HLS_WARMUP_SEGMENTS", "SEGMENT_KEEP_SECONDS", "CLEANUP_INTERVAL_MS", "ORPHAN_AGE_MS", "ENABLE_MULTI_QUALITY"];
    const direct = s.value("PREFER_DIRECT_PLAY");
    const directOn = direct === "" ? true : direct !== "false";
    const multi = s.value("ENABLE_MULTI_QUALITY");
    const hwItem = s.item("HWACCEL");
    return (
        <>
            <SectionTitle icon={Cpu} title="Streaming" desc="FFmpeg, hardware acceleration and playback." right={ff && <Chip tone={ff.available ? "ok" : "err"}>{ff.available ? "FFmpeg ready" : "FFmpeg not found"}</Chip>} />
            <div className="grid gap-5 lg:grid-cols-2">
                <Card title="FFmpeg information" desc="Used for transcoding and thumbnails.">
                    <Row label="Availability"><Chip tone={ff?.available ? "ok" : "err"}>{ff ? (ff.available ? "Available" : "Missing") : "Checking…"}</Chip></Row>
                    <Row label="Version">{ff?.version || "—"}</Row>
                    <Row label="Detected path"><span className="break-all font-mono text-[13px]">{ff?.path || "—"}</span></Row>
                    <Row label="Configuration"><Chip tone={ff?.available ? "ok" : "warn"}>{ff?.available ? "Configured" : "Not configured"}</Chip></Row>
                    <div className="mt-4 flex items-center justify-between gap-3 border-t border-base-content/8 pt-4">
                        <span className="text-sm text-base-content/55">{ff?.test ? (ff.test.ok ? `Last test passed ${fmtAgo(ff.test.at)}.` : `Last test failed: ${ff.test.message}`) : "Not tested yet."}</span>
                        <Btn kind="outline" busy={testing} onClick={testFfmpeg}>Test FFmpeg</Btn>
                    </div>
                </Card>
                <Card title="Hardware acceleration" desc="Detected hardware differs from what you select." right={<Btn busy={probing} onClick={probe} icon={RefreshCw}>Detect hardware</Btn>}>
                    <div role="radiogroup" aria-label="Hardware acceleration">
                        {(opts || []).map((o) => {
                            const checked = selected === o.id;
                            const disabled = o.detected === false && o.id !== "cpu";
                            return (
                                <label key={o.id} className={cx("flex cursor-pointer items-center gap-3 border-b border-base-content/6 py-3 last:border-0", disabled && "opacity-50")}>
                                    <input type="radio" name="hwaccel" className="radio radio-primary radio-sm" checked={checked} disabled={disabled || !hwItem?.editable} onChange={() => s.set("HWACCEL", o.id)} />
                                    <span className="flex-1">
                                        <span className="block text-[14px] font-semibold">{o.label}</span>
                                        <span className="block text-xs text-base-content/50">{checked && o.id !== "cpu" ? "Selected for transcoding" : o.id === "cpu" ? "Always available" : o.detected === false ? "No supported hardware found" : o.hint}</span>
                                    </span>
                                    <Chip tone={o.detected === true ? "ok" : o.detected === false ? "muted" : "info"}>{o.detected === true ? "Detected" : o.detected === false ? "Not detected" : "Not scanned"}</Chip>
                                </label>
                            );
                        })}
                    </div>
                    {hwItem?.locked && <p className="mt-3 text-xs text-base-content/55">{hwItem.note}</p>}
                </Card>
            </div>
            <Card title="Playback configuration" desc="Settings already supported by the backend." className="mt-5">
                <Grid>
                    <F s={s} k="TRANSCODE_PREFERENCE" label="Transcoding preference" options={[{ value: "auto", label: "Automatic" }, { value: "cpu", label: "CPU only (no hardware)" }]} />
                    <F s={s} k="HLS_SEGMENT_DURATION" label="HLS segment length" suffix="seconds" hint="Changing it mid-stream would break active sessions, so it applies after a restart." />
                    <F s={s} k="HLS_TEMP_DIR" label="Temporary transcoding directory" hint="Must be a dedicated folder FLUX can write to." mono placeholder="Default (data/hls-temp)" />
                    <F s={s} k="MAX_SESSIONS" label="Maximum concurrent transcodes" hint="Lower this if the server feels slow." />
                </Grid>
                <div className="mt-2">
                    <ToggleRow title="Prefer direct play" desc="Skip conversion when the device can play the file." checked={directOn} onChange={(v) => s.set("PREFER_DIRECT_PLAY", v ? "true" : "false")} disabled={!s.item("PREFER_DIRECT_PLAY")?.editable} />
                </div>
                <Collapsible title="Advanced streaming options" desc="Cleanup, caching and quality behavior of the HLS engine.">
                    <Grid>
                        <F s={s} k="MAX_TEMP_MB" label="Maximum temporary storage" suffix="MB" />
                        <F s={s} k="SESSION_TIMEOUT_MS" label="Session idle timeout" suffix="ms" />
                        <F s={s} k="HLS_WARMUP_SEGMENTS" label="Warm-up segments" hint="Segments generated before playback starts." />
                        <F s={s} k="SEGMENT_KEEP_SECONDS" label="Seek-back window" suffix="seconds" />
                        <F s={s} k="CLEANUP_INTERVAL_MS" label="Cleanup interval" suffix="ms" />
                        <F s={s} k="ORPHAN_AGE_MS" label="Orphan folder age" suffix="ms" />
                    </Grid>
                    <div className="mt-2">
                        <ToggleRow title="Multi-quality streaming" desc="Offer several resolutions per stream." checked={multi === "" ? true : multi !== "0"} onChange={(v) => s.set("ENABLE_MULTI_QUALITY", v ? "1" : "0")} disabled={!s.item("ENABLE_MULTI_QUALITY")?.editable} note={s.item("ENABLE_MULTI_QUALITY")?.locked ? s.item("ENABLE_MULTI_QUALITY").note : "Applies after a restart."} />
                    </div>
                </Collapsible>
                <div className="mt-5">
                    <SaveBar s={s} keys={[...hwKeys, ...advKeys]} note={s.restart.length ? "Some saved changes wait for a restart." : ""} />
                </div>
            </Card>
        </>
    );
}

// ─── Storage ─────────────────────────────────────────────────────────────────
export function StorageSection() {
    const s = useSection("storage");
    const toast = useToast();
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(false);
    const [confirm, setConfirm] = useState(null);
    const [busy, setBusy] = useState(false);
    const load = useCallback(async () => {
        setLoading(true);
        try {
            setData(await settingsApi.storage());
        } catch (e) {
            toast(e.message, "err");
        } finally {
            setLoading(false);
        }
    }, [toast]);
    useEffect(() => {
        load();
    }, [load]);
    const run = async () => {
        setBusy(true);
        try {
            const r = confirm === "temp" ? await settingsApi.cleanTemp() : await settingsApi.clearCache();
            toast(confirm === "temp" ? `Cleaned ${r.removed} temporary folder(s), freed ${fmtBytes(r.freedBytes)}${r.skippedActive ? ` · ${r.skippedActive} active stream(s) untouched` : ""}` : `Cache cleared, freed ${fmtBytes(r.freedBytes)}`);
            setConfirm(null);
            load();
        } catch (e) {
            toast(e.message, "err");
        } finally {
            setBusy(false);
        }
    };
    if (!s.items) return s.loadError ? <ErrorBox s={s} /> : <Skeleton h={520} />;
    const total = (data?.totals?.used || 0) + (data?.totals?.available || 0);
    const pct = total ? Math.min(100, (data.totals.used / total) * 100) : 0;
    return (
        <>
            <SectionTitle icon={Database} title="Storage" desc="Media folders, free space and cache." right={data?.lowCount > 0 && <Chip tone="warn">{data.lowCount} folder{data.lowCount > 1 ? "s" : ""} low</Chip>} />
            <Card title="Storage information" desc="Media folders configured in Libraries." right={<Chip tone="ok">Monitoring on</Chip>}>
                <div className="flex items-baseline justify-between text-sm">
                    <span><b className="text-base">{fmtBytes(data?.totals?.used)}</b> used</span>
                    <span className="text-base-content/60">{fmtBytes(data?.totals?.available)} available</span>
                </div>
                <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-base-content/12" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                </div>
                <div className="mt-5 overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="border-b border-base-content/8 text-left text-xs uppercase tracking-wider text-base-content/50">
                                <th className="py-3 font-semibold">Directory</th><th className="font-semibold">Used</th><th className="font-semibold">Available</th><th className="font-semibold">Status</th>
                            </tr>
                        </thead>
                        <tbody>
                            {(data?.directories || []).map((d) => (
                                <tr key={d.id || d.path} className="border-b border-base-content/6">
                                    <td className="break-all py-3.5 font-mono text-[13px]">{d.path}</td>
                                    <td>{fmtBytes(d.used)}</td>
                                    <td>{fmtBytes(d.available)}</td>
                                    <td><Chip tone={d.status === "low" ? "warn" : d.status === "monitoring" ? "ok" : "muted"}>{d.status === "low" ? "Low space" : d.status === "monitoring" ? "Monitoring" : "Unknown"}</Chip></td>
                                </tr>
                            ))}
                            {data && !data.directories.length && (
                                <tr><td colSpan={4} className="py-6 text-center text-base-content/55">No media folders yet. Add one in Libraries.</td></tr>
                            )}
                        </tbody>
                    </table>
                </div>
                <div className="mt-4 flex items-center justify-between gap-3 border-t border-base-content/8 pt-4">
                    <span className="text-sm text-base-content/55">Folders are managed in Libraries. This page cannot browse the filesystem.</span>
                    <Btn icon={RefreshCw} busy={loading} onClick={load}>Refresh Storage Information</Btn>
                </div>
            </Card>
            <Card title="Cache management" desc="Clear only what FLUX can safely rebuild." className="mt-5">
                <div className="grid gap-x-10 md:grid-cols-2">
                    <Row label="Current cache usage">{fmtBytes(data?.cache?.bytes)}</Row>
                    <Row label="Temporary files">{fmtBytes(data?.cache?.tempBytes)}</Row>
                    <Row label="Cache directory"><span className="break-all font-mono text-[12px]">{data?.cache?.directory || "—"}</span></Row>
                    <Row label="Last cleanup">{data?.cache?.lastCleanup ? fmtAgo(data.cache.lastCleanup) : "Never"}</Row>
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-base-content/8 pt-4">
                    <span className="text-sm text-base-content/55">Both actions ask for confirmation first.</span>
                    <div className="flex gap-3">
                        <Btn onClick={() => setConfirm("temp")}>Clean Temporary Files</Btn>
                        <Btn kind="danger" icon={Trash2} onClick={() => setConfirm("cache")}>Clear Cache</Btn>
                    </div>
                </div>
            </Card>
            <Card title="Monitoring and file types" desc="Low-space alerts, scanning and supported file extensions." className="mt-5">
                <Grid>
                    <F s={s} k="STORAGE_ALERT_PERCENT" label="Alert when a disk is this full" suffix="%" />
                    <F s={s} k="STORAGE_ALERT_MIN_FREE_GB" label="Alert when free space is below" suffix="GB" />
                    <F s={s} k="STORAGE_CHECK_INTERVAL_MS" label="Check every" suffix="ms" />
                    <F s={s} k="STORAGE_ALERT_COOLDOWN_MS" label="Repeat alert after" suffix="ms" />
                    <F s={s} k="VIDEO_EXTENSIONS" label="Video file types" className="md:col-span-2" mono hint="Comma-separated, e.g. .mp4,.mkv" />
                    <F s={s} k="SUBTITLE_EXTENSIONS" label="Subtitle file types" className="md:col-span-2" mono />
                    <F s={s} k="CACHE_TTL_MS" label="Library scan cache lifetime" suffix="ms" />
                    <F s={s} k="FFPROBE_CACHE_FILE" label="FFprobe cache file" mono placeholder="Optional" />
                </Grid>
                <div className="mt-5"><SaveBar s={s} /></div>
            </Card>
            {confirm && (
                <ConfirmDialog
                    title={confirm === "temp" ? "Clean temporary files?" : "Clear the cache?"}
                    body={confirm === "temp" ? "Finished or abandoned transcoding folders are deleted. Streams that are playing right now are not touched." : "Thumbnails and cached scan results are deleted. FLUX rebuilds them on demand, so the next page loads may be slower."}
                    confirmLabel={confirm === "temp" ? "Clean files" : "Clear cache"}
                    danger={confirm === "cache"}
                    busy={busy}
                    onCancel={() => setConfirm(null)}
                    onConfirm={run}
                />
            )}
        </>
    );
}
