import { useEffect, useLayoutEffect, useRef } from "react";
import { createBrowserRouter, Outlet, useLocation, useNavigationType } from "react-router";
import Root from "../Layout/Root";
import Home from "../Pages/Home/Home";
import AllCategory from "../Pages/Category/AllCategory";
import CategoryPage from "../Pages/Category/CategoryPage";
import MediaDetails from "../Pages/Media/Details/MediaDetails";
import PersonPage from "../Pages/Person/PersonPage";
import ReviewPage from "../Pages/Review/ReviewPage";
import DiscussionPage from "../Pages/Discussion/DiscussionPage";
import DiscoverPage from "../Pages/Discover/DiscoverPage";
import Movies from "../Pages/Media/Movies/Movies";
import Series from "../Pages/Media/Series/Series";
import Anime from "../Pages/Media/Anime/Anime";
import PlayerPage from "../Pages/Player/PlayerPage";
import Settings from "../Pages/Settings/Settings";
import WatchList from "../Pages/WatchList/WatchList";
import WatchTime from "../Pages/WatchTime/WatchTime";
import RecommendationsPage from "../Pages/Recommendations/RecommendationsPage";
// import Player from "../Pages/Player/Player";
import TermsPage from "../Pages/Terms/TermsPage";
import PrivacyPage from "../Pages/Privacy/PrivacyPage";
import LicensesPage from "../Pages/Licenses/LicensesPage";
import OAuthCallbackPage from "../Pages/Auth/OAuthCallbackPage";
import LoginPage from "../Pages/Auth/LoginPage";
import RegisterPage from "../Pages/Auth/RegisterPage";
import VerifyEmailPage from "../Pages/Auth/VerifyEmailPage";
import ForgotPasswordPage from "../Pages/Auth/ForgotPasswordPage";
import PendingPage from "../Pages/Auth/PendingPage";
import ExpiredPage, { AccessDeniedPage } from "../Pages/Auth/ExpiredPage";
import AuthLayout from "../Layout/AuthLayout";
import AuthGate from "../Auth/AuthGate";
import PlaybackGate from "../Auth/PlaybackGate";
import GuestOnly from "../Auth/GuestOnly";
import MyMedia from "../Pages/Media/MyMedia/MyMedia";

// ─── Error Pages ────────────────────────────────────────────────────────────
import ErrorLayout from "../Layout/ErrorLayout";
import { Error401, Error403, Error404, Error429, Error500, ErrorTimeout, ErrorNetwork } from "../Errors";

// ── Admin Dashboard (lazy for code splitting) ──────────────────────────────
import DashboardLayout from "../Dashboard/DashboardLayout";
import DashOverview from "../Dashboard/Pages/DashOverview";
import DashUsers from "../Dashboard/Pages/DashUsers";
import DashStreams from "../Dashboard/Pages/DashStreams";
import DashHealth from "../Dashboard/Pages/DashHealth";
import DashLogs from "../Dashboard/Pages/DashLogs";
import DashLibraries from "../Dashboard/Pages/DashLibraries";
import DashMedia from "../Dashboard/Pages/DashMedia";
import DashJobs from "../Dashboard/Pages/DashJobs";
import DashUploads from "../Dashboard/Pages/DashUploads";
import DashStorage from "../Dashboard/Pages/DashStorage";
import DashIPTV from "../Dashboard/Pages/DashIPTV";
import DashAnnouncements from "../Dashboard/Pages/DashAnnouncements";
import DashSubtitles from "../Dashboard/Pages/DashSubtitles";
import DashSettings from "../Dashboard/Pages/DashSettings";
import SetupGate from "../Setup/SetupGate";
import WelcomePage from "../Setup/WelcomePage";
import IntroductionPage from "../Setup/IntroductionPage";
import SetupWizard from "../Setup/SetupWizard";
import ErrorPreview from "../Errors/ErrorPreview";
import ErrorShowcase from "../Errors/ErrorShowcase";
// import Live from "../Pages/Media/Live/Live";
import LivePlayerPage from "../Pages/Player/LivePlayerPage";
import Live from "../Pages/Live/Live";
import LiveCategory from "../Pages/Live/LiveCategory";
import { withResolvedMediaId } from "./MediaIdGate";
import MediaDetailsSkeleton from "../Components/Media/MediaDetailsSkeleton";

// /media/:id and /player/:id accept the short 9-char alias as well as a long id (see MediaIdGate).
const PlayerRoute = withResolvedMediaId(PlayerPage);
const MediaDetailsRoute = withResolvedMediaId(MediaDetails, MediaDetailsSkeleton);

// ─── App-wide scroll restoration ─────────────────────────────────────────────────────────────────────
// Replaces <ScrollRestoration />. Why: on reload the saved position was applied while the page was still
// short (auth gate / data loading). The browser clamped it to the bottom (footer), and when the content then
// grew, scroll anchoring kept the footer in view -> page ended up at the END.
// Here the saved position is applied only once the page is tall enough, with scroll anchoring off while waiting.
//   PUSH            -> top (or #hash target)
//   REPLACE         -> position untouched
//   POP / reload    -> saved position, applied when the page is tall enough (max 5 s, user scroll cancels)
if (typeof window !== "undefined" && "scrollRestoration" in window.history) window.history.scrollRestoration = "manual";

const SCROLL_STORE = "flux:scroll";
const SCROLL_KEEP = 60;
const readScroll = () => {
    try {
        return JSON.parse(sessionStorage.getItem(SCROLL_STORE)) || {};
    } catch {
        return {};
    }
};
const writeScroll = (key, y) => {
    try {
        const all = readScroll();
        delete all[key]; // re-insert so the newest keys stay last
        all[key] = Math.round(y);
        const keys = Object.keys(all);
        if (keys.length > SCROLL_KEEP) for (const k of keys.slice(0, keys.length - SCROLL_KEEP)) delete all[k];
        sessionStorage.setItem(SCROLL_STORE, JSON.stringify(all));
    } catch {
        /* storage full / blocked — restoration is best-effort */
    }
};

function AppScroll() {
    const location = useLocation();
    const navType = useNavigationType();
    const keyRef = useRef(location.key);
    const restoringRef = useRef(false);

    // Save (throttled to one write per frame). Never while a restore is pending: the page is still short then and
    // the clamped value would overwrite the real saved position.
    useEffect(() => {
        let raf = 0;
        const save = () => {
            if (!restoringRef.current) writeScroll(keyRef.current, window.scrollY);
        };
        const onScroll = () => {
            if (raf) return;
            raf = requestAnimationFrame(() => {
                raf = 0;
                save();
            });
        };
        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("pagehide", save);
        return () => {
            window.removeEventListener("scroll", onScroll);
            window.removeEventListener("pagehide", save);
            if (raf) cancelAnimationFrame(raf);
        };
    }, []);

    // Runs before paint on every navigation (and on first load / reload).
    useLayoutEffect(() => {
        keyRef.current = location.key;
        restoringRef.current = false;

        if (navType === "PUSH") {
            const id = location.hash ? decodeURIComponent(location.hash.slice(1)) : "";
            if (id) {
                const raf = requestAnimationFrame(() => {
                    const el = document.getElementById(id);
                    if (el) el.scrollIntoView();
                    else window.scrollTo(0, 0);
                });
                return () => cancelAnimationFrame(raf);
            }
            window.scrollTo(0, 0);
            return;
        }
        if (navType !== "POP") return; // REPLACE: leave the position alone

        const target = readScroll()[location.key];
        if (!(target > 0)) {
            window.scrollTo(0, 0);
            return;
        }

        restoringRef.current = true;
        const root = document.documentElement;
        const prevAnchor = root.style.overflowAnchor;
        root.style.overflowAnchor = "none";
        let done = false;
        let ro = null;
        let timer = 0;
        const stop = ["wheel", "touchstart", "mousedown", "keydown"];

        const finish = () => {
            if (done) return;
            done = true;
            ro?.disconnect();
            clearTimeout(timer);
            stop.forEach((e) => window.removeEventListener(e, finish));
            root.style.overflowAnchor = prevAnchor;
            restoringRef.current = false;
        };
        const attempt = (force) => {
            if (done) return;
            const max = root.scrollHeight - window.innerHeight;
            if (max >= target - 2 || force) {
                window.scrollTo(0, Math.min(target, Math.max(max, 0)));
                finish();
            } // else: still too short — stay put (top), not at the bottom
        };

        stop.forEach((e) => window.addEventListener(e, finish, { passive: true }));
        ro = new ResizeObserver(() => attempt(false));
        ro.observe(document.body);
        timer = setTimeout(() => attempt(true), 5000);
        attempt(false);
        return finish;
    }, [location.key, navType, location.hash]);

    return null;
}

// Every route below is a child of this pathless shell, so one <AppScroll /> covers main app, dashboard,
// auth, playback and error branches.
function AppShell() {
    return (
        <SetupGate>
            <Outlet />
            <AppScroll />
        </SetupGate>
    );
}

const routes = [
    // ─── First-run installation (SetupGate sends everyone here until InstallState is "complete", then away again) ───
    { path: "/setup", Component: WelcomePage },
    { path: "/setup/introduction", Component: IntroductionPage },
    { path: "/setup/wizard", Component: SetupWizard },

    // ─── Authentication — full pages on their own layout (no Navbar / Footer) ─────────────────
    // /login and /register bounce signed-in users away (GuestOnly). /verify-email, /pending and
    // /access-* need a session but NOT an approved/verified one, so they are not behind AuthGate.
    {
        Component: AuthLayout,
        children: [
            {
                Component: GuestOnly,
                children: [
                    { path: "/login", Component: LoginPage },
                    { path: "/register", Component: RegisterPage },
                    { path: "/forgot-password", Component: ForgotPasswordPage },
                ],
            },
            { path: "/verify-email", Component: VerifyEmailPage },
            { path: "/pending", Component: PendingPage }, // optional status page — pending users are NOT forced here
            { path: "/access-expired", Component: ExpiredPage },
            { path: "/access-denied", Component: AccessDeniedPage },
            { path: "/auth/callback", Component: OAuthCallbackPage },
        ],
    },

    // ─── Playback routes — verified AND approved (PlaybackGate shows the approval modal otherwise) ───
    {
        Component: PlaybackGate,
        children: [
            { path: "/player/:id", Component: PlayerRoute },
            // Live player — simple dedicated page, no main layout
            { path: "/live/watch/:id", Component: LivePlayerPage, errorElement: <Error500 /> },
        ],
    },

    // ─── Admin Dashboard (server enforces admin on every API call; this keeps unverified users out) ───
    {
        Component: AuthGate,
        children: [
            {
                path: "/dashboard",
                Component: DashboardLayout,
                children: [
                    { index: true, Component: DashOverview },
                    { path: "users", Component: DashUsers },
                    { path: "streams", Component: DashStreams },
                    { path: "health", Component: DashHealth },
                    { path: "logs", Component: DashLogs },
                    { path: "libraries", Component: DashLibraries },
                    { path: "iptv", Component: DashIPTV },
                    { path: "media", Component: DashMedia },
                    { path: "subtitles", Component: DashSubtitles },
                    { path: "jobs", Component: DashJobs },
                    { path: "uploads", Component: DashUploads },
                    { path: "storage", Component: DashStorage },
                    { path: "announcements", Component: DashAnnouncements },
                    { path: "settings", Component: DashSettings }, // server configuration (admin only; the API enforces it too)
                ],
            },
        ],
    },

    // ─── Main app ────────────────────────────────────────────────────────────────────────────
    // Browsing needs a signed-in, VERIFIED account — not administrator approval. Verified pending
    // users see Home, Movies, Series, Live listings, Discover, details pages, search…
    {
        path: "/",
        Component: Root,
        children: [
            {
                Component: AuthGate,
                children: [
                    { index: true, Component: Home },
                    { path: "category/all", Component: AllCategory },
                    { path: "category/:name", Component: CategoryPage },
                    { path: "media/:id", Component: MediaDetailsRoute },
                    { path: "person/:personId", Component: PersonPage },
                    { path: "review/:id", Component: ReviewPage },
                    { path: "discussion/:id", Component: DiscussionPage },
                    { path: "discover", Component: DiscoverPage },
                    { path: "live", Component: Live },
                    { path: "live/category/:slug", Component: LiveCategory },
                    { path: "movies", Component: Movies },
                    { path: "series", Component: Series },
                    { path: "anime", Component: Anime },
                    { path: "settings", Component: Settings },
                    { path: "watchlist", Component: WatchList },
                    { path: "my-activity", Component: WatchTime },
                    { path: "recommendations", Component: RecommendationsPage },
                    { path: "my-media", Component: MyMedia },
                ],
            },
            // legal pages stay public (linked from the sign-up form)
            { path: "terms", Component: TermsPage },
            { path: "privacy", Component: PrivacyPage },
            { path: "licenses", Component: LicensesPage },
        ],
    },

    ...(import.meta.env.DEV
        ? [
              {
                  path: "/dev/errors",
                  Component: ErrorShowcase,
              },
              {
                  path: "/dev/errors/:code",
                  Component: ErrorPreview,
              },
          ]
        : []),

    // ─── Error System ──────────────────────────────────────────────────────────
    {
        Component: ErrorLayout,
        children: [
            { path: "401", Component: Error401 },
            { path: "403", Component: Error403 },
            { path: "404", Component: Error404 },
            { path: "429", Component: Error429 },
            { path: "500", Component: Error500 },
            { path: "timeout", Component: ErrorTimeout },
            { path: "network", Component: ErrorNetwork },
            { path: "*", Component: Error404 }, // Catch-all inside ErrorLayout defaults to 404
        ],
    },
];

export const router = createBrowserRouter([{ Component: AppShell, children: routes }]);
