"use strict";

/**
 * auth/services/googleOAuth.js
 * Google OAuth2 token exchange.
 * OPTIONAL — graceful no-op if GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET are missing.
 */

// Read at call time (configManager keeps process.env current) so dashboard edits apply without a restart.
// The sign-in switch lives in Settings → Authentication (AUTH_GOOGLE_LOGIN_ENABLED).
const clientId = () => process.env.GOOGLE_CLIENT_ID;
const clientSecret = () => process.env.GOOGLE_CLIENT_SECRET;
const callbackUrl = () => process.env.GOOGLE_CALLBACK_URL || `http://localhost:${process.env.PORT || 5000}/auth/google/callback`;

/**
 * Whether Google OAuth is fully configured.
 */
function isGoogleEnabled() {
    return !!(clientId() && clientSecret()) && String(process.env.AUTH_GOOGLE_LOGIN_ENABLED ?? "true").toLowerCase() !== "false";
}

/**
 * Build the Google OAuth authorization URL.
 * Returns null if Google OAuth is not configured.
 */
function getAuthUrl(state) {
    if (!isGoogleEnabled()) return null;

    const params = new URLSearchParams({
        client_id: clientId(),
        redirect_uri: callbackUrl(),
        response_type: "code",
        scope: "openid email profile",
        access_type: "offline",
        prompt: "select_account",
        state: String(state || ""), // CSRF: callback must echo the value stored in the flux_oauth_state cookie
    });

    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

/**
 * Exchange an authorization code for Google user info.
 * Returns { googleId, email, name, avatar, emailVerified } or throws.
 */
async function exchangeCode(code) {
    if (!isGoogleEnabled()) {
        throw new Error("Google OAuth is not configured");
    }

    // Exchange code for tokens
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            code,
            client_id: clientId(),
            client_secret: clientSecret(),
            redirect_uri: callbackUrl(),
            grant_type: "authorization_code",
        }),
    });

    if (!tokenRes.ok) {
        const err = await tokenRes.text();
        throw new Error(`Google token exchange failed: ${err}`);
    }

    const tokens = await tokenRes.json();
    const accessToken = tokens.access_token;

    // Fetch user profile
    const profileRes = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
        headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!profileRes.ok) {
        throw new Error("Failed to fetch Google user info");
    }

    const profile = await profileRes.json();

    return {
        googleId: profile.sub,
        email: profile.email,
        name: profile.name || profile.email,
        avatar: profile.picture || null,
        emailVerified: profile.email_verified === true || profile.email_verified === "true" ? true : profile.email_verified === false ? false : undefined,
    };
}

module.exports = { isGoogleEnabled, getAuthUrl, exchangeCode };
