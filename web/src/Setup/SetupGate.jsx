// web/src/Setup/SetupGate.jsx
// Wraps the whole router. While installation is incomplete every page except /setup/* redirects to the wizard;
// once it is complete /setup/* redirects to /login — the wizard can never come back after a restart because the
// state lives in the database (InstallState), not in this browser.
import { useEffect, useState, useCallback } from "react";
import { Navigate, useLocation } from "react-router";
import { RefreshCw, ServerCrash } from "lucide-react";
import { setupApi } from "./setupApi";
import { initConnection, getConnection, subscribeConnection } from "../Api/connection";
import Logo from "../Components/Layout/Logo";

let cached = null; // { installed, ... } for the lifetime of the page

export function useSetupStatus() {
    const [state, setState] = useState(cached ? { loading: false, data: cached } : { loading: true });
    const load = useCallback(async () => {
        setState((s) => ({ ...s, loading: true, error: null }));
        try {
            const conn = await initConnection();
            if (conn.status !== "connected") throw Object.assign(new Error(conn.error?.message || "Cannot reach the FLUX server."), { connection: conn });
            const data = await setupApi.status();
            cached = data;
            setState({ loading: false, data });
        } catch (error) {
            setState({ loading: false, error });
        }
    }, []);
    useEffect(() => {
        if (!cached) load();
    }, [load]);
    return { ...state, reload: load, markInstalled: () => (cached = { ...(cached || {}), installed: true }) };
}

function Splash({ children }) {
    return <div className="min-h-screen bg-base-100 flex items-center justify-center p-6">{children}</div>;
}

export default function SetupGate({ children }) {
    const { pathname } = useLocation();
    const { loading, data, error, reload } = useSetupStatus();
    const [conn, setConn] = useState(getConnection());
    useEffect(() => subscribeConnection(setConn), []);
    const inSetup = pathname === "/setup" || pathname.startsWith("/setup/");

    if (loading && !data)
        return (
            <Splash>
                <div className="flex flex-col items-center gap-4">
                    <Logo link={false} />
                    <span className="loading loading-spinner loading-md text-primary" />
                    <p className="text-sm text-base-content/50">{conn.status === "connecting" ? "Finding your FLUX server…" : "Loading…"}</p>
                </div>
            </Splash>
        );

    if (error && !data)
        return (
            <Splash>
                <div className="max-w-md w-full rounded-2xl border border-base-content/10 bg-base-200 p-8 text-center">
                    <div className="mx-auto w-12 h-12 rounded-xl bg-error/10 text-error flex items-center justify-center mb-4">
                        <ServerCrash size={22} />
                    </div>
                    <h1 className="text-xl font-bold mb-2">Cannot reach FLUX</h1>
                    <p className="text-sm text-base-content/60 mb-1">{error.message}</p>
                    {conn.error?.tried && <p className="text-xs text-base-content/40 mb-5">Tried: {conn.error.tried.join(" → ")}</p>}
                    <button className="btn btn-primary btn-sm gap-2" onClick={reload}>
                        <RefreshCw size={14} /> Try again
                    </button>
                </div>
            </Splash>
        );

    if (data && data.installed === false && !inSetup) return <Navigate to="/setup" replace />;
    if (data && data.installed === true && inSetup) return <Navigate to="/login" replace />;
    return children;
}
