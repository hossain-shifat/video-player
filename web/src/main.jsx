import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { RouterProvider } from "react-router";
import { router } from "./Routes/Routes.jsx";
import { ThemeProvider } from "./Context/themeContext.jsx";
import { ApiProvider } from "./Context/apiContext.jsx";
import { AuthProvider } from "./Auth/AuthContext.jsx";
import { AuthModalProvider } from "./Auth/AuthModalContext.jsx";
import { QueryProvider } from "./Providers/QueryProvider.jsx";
import { listenToServiceWorker } from "./Utils/push.js";
import { initConnection } from "./Api/connection.js";

// Clicking a system (push) notification while FLUX is already open: route inside the SPA —
// no reload, so playback isn't interrupted. The bell opens the details modal for ?n=<id>.
listenToServiceWorker({ onOpen: (id) => router.navigate(id ? `/?n=${encodeURIComponent(id)}` : "/") });

// Sign-in / registration / verification are full pages now (/login, /register, /verify-email).
// AuthModalProvider is a thin shim so existing openAuthModal() callers navigate to those pages.
function AppWithModal() {
    return (
        <AuthModalProvider navigate={(to, opts) => router.navigate(to, opts)}>
            <ApiProvider>
                <RouterProvider router={router} />
            </ApiProvider>
        </AuthModalProvider>
    );
}

// Find the backend BEFORE the first render (same origin → remembered → VITE_API_URL → page host:port), so the very
// first API call already goes to the right place. Capped at 4 s: if nothing answers, the app still renders and
// SetupGate shows an actionable "Cannot reach FLUX" screen with a retry button.
Promise.race([initConnection(), new Promise((resolve) => setTimeout(resolve, 4000))]).finally(() => {
    createRoot(document.getElementById("root")).render(
        <StrictMode>
            <QueryProvider>
                <ThemeProvider>
                    <AuthProvider>
                        <AppWithModal />
                    </AuthProvider>
                </ThemeProvider>
            </QueryProvider>
        </StrictMode>,
    );
});
