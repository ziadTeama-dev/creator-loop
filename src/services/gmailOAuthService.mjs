import {
    createHash,
    randomBytes,
    timingSafeEqual
} from "node:crypto";
import { HttpError } from "../utils/httpError.mjs";

export const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
export const GMAIL_OIDC_SCOPES = ["openid", "email"];
export const GMAIL_CALLBACK_PATH = "/api/integrations/gmail/callback";
const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_ENDPOINT = "https://openidconnect.googleapis.com/v1/userinfo";
const GOOGLE_REVOKE_ENDPOINT = "https://oauth2.googleapis.com/revoke";

const getGoogleConfig = () => {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    const redirectUri = process.env.GOOGLE_REDIRECT_URI;

    if (!clientId || !clientSecret || !redirectUri) {
        throw new HttpError(
            503,
            "Gmail connection is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI."
        );
    }

    return { clientId, clientSecret, redirectUri };
};

export const createOAuthState = () => randomBytes(32).toString("base64url");

export const hashOAuthState = (state) =>
    createHash("sha256").update(state).digest("hex");

export const createPkcePair = () => {
    const verifier = randomBytes(48).toString("base64url");
    const challenge = createHash("sha256")
        .update(verifier)
        .digest("base64url");

    return { verifier, challenge };
};

export const statesMatch = (expected, actual) => {
    if (typeof expected !== "string" || typeof actual !== "string") return false;

    const left = Buffer.from(expected);
    const right = Buffer.from(actual);

    return left.length === right.length && timingSafeEqual(left, right);
};

/** Build Google's authorization URL using only the scopes needed for sending. */
export const buildGmailAuthorizationUrl = ({ state, codeChallenge }) => {
    const { clientId, redirectUri } = getGoogleConfig();
    const url = new URL(GOOGLE_AUTH_ENDPOINT);

    url.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: [...GMAIL_OIDC_SCOPES, GMAIL_SEND_SCOPE].join(" "),
        access_type: "offline",
        prompt: "consent",
        include_granted_scopes: "true",
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256"
    }).toString();

    return url.toString();
};

const parseGoogleError = (payload) =>
    String(payload?.error || payload?.error_description || "Google authorization failed.");

export const exchangeGoogleAuthorizationCode = async (code, codeVerifier, options = {}) => {
    const config = getGoogleConfig();
    const fetchImpl = options.fetchImpl || fetch;
    let response;

    try {
        response = await fetchImpl(GOOGLE_TOKEN_ENDPOINT, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
                code,
                client_id: config.clientId,
                client_secret: config.clientSecret,
                redirect_uri: config.redirectUri,
                grant_type: "authorization_code",
                code_verifier: codeVerifier
            }),
            signal: AbortSignal.timeout(15000)
        });
    } catch {
        throw new HttpError(503, "Google could not be reached to complete Gmail connection. Try connecting again.");
    }

    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.access_token) {
        throw new HttpError(502, "Google did not complete the Gmail authorization. Please connect again.");
    }

    return payload;
};

export const getGoogleAccountInfo = async (accessToken, options = {}) => {
    const fetchImpl = options.fetchImpl || fetch;
    let response;

    try {
        response = await fetchImpl(GOOGLE_USERINFO_ENDPOINT, {
            headers: { Authorization: "Bearer " + accessToken },
            signal: AbortSignal.timeout(10000)
        });
    } catch {
        throw new HttpError(503, "Google account details could not be verified. Please try connecting again.");
    }

    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.email || payload.email_verified !== true) {
        throw new HttpError(502, "Google did not return a verified email address for this account.");
    }

    return {
        email: String(payload.email).trim().toLowerCase(),
        name: String(payload.name || "").slice(0, 120)
    };
};

export const refreshGoogleAccessToken = async (refreshToken, options = {}) => {
    const { clientId, clientSecret } = getGoogleConfig();
    const fetchImpl = options.fetchImpl || fetch;
    let response;

    try {
        response = await fetchImpl(GOOGLE_TOKEN_ENDPOINT, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
                client_id: clientId,
                client_secret: clientSecret,
                refresh_token: refreshToken,
                grant_type: "refresh_token"
            }),
            signal: AbortSignal.timeout(15000)
        });
    } catch {
        const error = new HttpError(503, "Google could not be reached. The email was not sent.");
        error.deliveryUnknown = false;
        throw error;
    }

    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.access_token) {
        if (payload.error === "invalid_grant") {
            const error = new HttpError(409, "Your Gmail connection has expired or been revoked. Reconnect Gmail before sending.");
            error.code = "GMAIL_REAUTH_REQUIRED";
            throw error;
        }

        throw new HttpError(502, "Google could not refresh the Gmail authorization. Reconnect and try again.");
    }

    return payload;
};

export const revokeGoogleToken = async (token, options = {}) => {
    if (!token) return;

    const fetchImpl = options.fetchImpl || fetch;
    try {
        await fetchImpl(GOOGLE_REVOKE_ENDPOINT, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({ token }),
            signal: AbortSignal.timeout(10000)
        });
    } catch {
        // Local disconnect still succeeds if Google's revoke endpoint is unavailable.
    }
};

export const getGoogleOAuthCookieOptions = () => ({
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" || process.env.COOKIE_SECURE === "true",
    sameSite: "lax",
    path: GMAIL_CALLBACK_PATH,
    maxAge: 10 * 60 * 1000
});
