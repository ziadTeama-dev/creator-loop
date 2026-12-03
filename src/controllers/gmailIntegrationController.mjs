import { GmailConnection } from "../model/gmailConnection.mjs";
import { GmailOAuthState } from "../model/gmailOAuthState.mjs";
import { User } from "../model/user.mjs";
import { encryptSecret, decryptSecret, validateTokenEncryptionKey } from "../security/tokenEncryption.mjs";
import {
    buildGmailAuthorizationUrl,
    createOAuthState,
    createPkcePair,
    exchangeGoogleAuthorizationCode,
    getGoogleAccountInfo,
    getGoogleOAuthCookieOptions,
    hashOAuthState,
    revokeGoogleToken,
    statesMatch,
    GMAIL_SEND_SCOPE
} from "../services/gmailOAuthService.mjs";

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const OAUTH_COOKIE = "mq_gmail_oauth_state";

const getAppUrl = (gmailStatus) => {
    const origin = process.env.APP_ORIGIN || "http://localhost:3000";
    const url = new URL("/", origin);
    url.searchParams.set("gmail", gmailStatus);
    return url.toString();
};

const clearOAuthCookie = (res) => {
    res.clearCookie(OAUTH_COOKIE, {
        ...getGoogleOAuthCookieOptions(),
        maxAge: undefined
    });
};

/** Start a browser-bound Google OAuth flow for the currently signed-in user. */
export const startGmailConnection = async (req, res) => {
    const authorizationUrl = buildGmailAuthorizationUrl({
        state: "configuration-check",
        codeChallenge: "configuration-check"
    });
    validateTokenEncryptionKey();

    const state = createOAuthState();
    const { verifier, challenge } = createPkcePair();
    const redirectUrl = buildGmailAuthorizationUrl({
        state,
        codeChallenge: challenge
    });

    await GmailOAuthState.create({
        stateHash: hashOAuthState(state),
        codeVerifier: verifier,
        userId: req.user.id,
        workspaceId: req.user.workspaceId,
        expiresAt: new Date(Date.now() + OAUTH_STATE_TTL_MS)
    });

    // SameSite=Lax is required because Google returns through a top-level GET.
    res.cookie(OAUTH_COOKIE, state, getGoogleOAuthCookieOptions());
    return res.redirect(redirectUrl);
};

/**
 * Google redirects here without the MarQuest access token. The one-time state
 * is bound to both the initiating browser cookie and the original MarQuest user.
 */
export const completeGmailConnection = async (req, res) => {
    const state = String(req.query.state || "");
    const stateCookie = req.cookies?.[OAUTH_COOKIE];
    const code = String(req.query.code || "");

    clearOAuthCookie(res);

    if (req.query.error) {
        return res.redirect(getAppUrl("cancelled"));
    }

    if (!statesMatch(stateCookie, state) || !state || !code) {
        return res.redirect(getAppUrl("invalid_state"));
    }

    const oauthState = await GmailOAuthState.findOneAndDelete({
        stateHash: hashOAuthState(state),
        expiresAt: { $gt: new Date() }
    }).select("+codeVerifier");

    if (!oauthState) {
        return res.redirect(getAppUrl("expired"));
    }

    try {
        const user = await User.findOne({
            _id: oauthState.userId,
            workspaceId: oauthState.workspaceId,
            isActive: true
        });

        if (!user) {
            return res.redirect(getAppUrl("account_unavailable"));
        }

        const tokens = await exchangeGoogleAuthorizationCode(
            code,
            oauthState.codeVerifier
        );
        const grantedScopes = String(tokens.scope || "").split(/\s+/).filter(Boolean);

        if (!grantedScopes.includes(GMAIL_SEND_SCOPE)) {
            return res.redirect(getAppUrl("permission_missing"));
        }

        const googleAccount = await getGoogleAccountInfo(tokens.access_token);
        const existingConnection = await GmailConnection.findOne({ userId: user._id })
            .select("+refreshTokenEncrypted");

        // Google may omit a new refresh token when the same account has already
        // granted access. Reuse it only when the verified Google email matches.
        const refreshToken = tokens.refresh_token ||
            (existingConnection?.status === "connected" && existingConnection?.email === googleAccount.email
                ? decryptSecret(existingConnection.refreshTokenEncrypted)
                : null);

        if (!refreshToken) {
            return res.redirect(getAppUrl("reconnect_required"));
        }

        const encryptedRefreshToken = encryptSecret(refreshToken);
        await GmailConnection.findOneAndUpdate(
            { userId: user._id },
            {
                $set: {
                    workspaceId: user.workspaceId,
                    email: googleAccount.email,
                    refreshTokenEncrypted: encryptedRefreshToken,
                    scopes: grantedScopes,
                    status: "connected",
                    connectedAt: new Date()
                }
            },
            { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
        );

        return res.redirect(getAppUrl("connected"));
    } catch (error) {
        console.error("Gmail connection failed:", error.message);
        return res.redirect(getAppUrl("error"));
    }
};

/** Return only the current user's Gmail connection metadata, never its tokens. */
export const getGmailConnection = async (req, res) => {
    const connection = await GmailConnection.findOne({
        userId: req.user.id,
        workspaceId: req.user.workspaceId
    }).select("email status connectedAt lastUsedAt");

    return res.status(200).json({
        success: true,
        data: connection
            ? {
                connected: connection.status === "connected",
                needsReauthorization: connection.status === "reauthorization_required",
                email: connection.email,
                connectedAt: connection.connectedAt,
                lastUsedAt: connection.lastUsedAt
            }
            : {
                connected: false,
                needsReauthorization: false,
                email: null,
                connectedAt: null,
                lastUsedAt: null
            }
    });
};

/** Disconnect only the current user's Gmail account and revoke its grant. */
export const disconnectGmailConnection = async (req, res) => {
    const connection = await GmailConnection.findOne({
        userId: req.user.id,
        workspaceId: req.user.workspaceId
    }).select("+refreshTokenEncrypted");

    if (connection) {
        // Remove local access first; a temporary Google outage must not prevent disconnect.
        await GmailConnection.deleteOne({ _id: connection._id });

        try {
            await revokeGoogleToken(decryptSecret(connection.refreshTokenEncrypted));
        } catch (error) {
            console.warn("Google token revocation could not be confirmed:", error.message);
        }
    }

    return res.status(200).json({
        success: true,
        message: "Your Gmail account has been disconnected."
    });
};
