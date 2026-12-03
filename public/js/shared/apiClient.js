/**
 * Shared authenticated API client for every frontend feature.
 *
 * This module owns cookie/CSRF headers, refresh-token rotation, and the
 * workspace consistency header. Feature modules should never call fetch()
 * directly for protected product endpoints.
 */

const readCookie = (name) => document.cookie.split("; ")
    .find((part) => part.startsWith(name + "="))
    ?.slice(name.length + 1);

export const csrfHeaders = () => {
    const token = readCookie("mq_csrf");
    return token ? { "x-csrf-token": decodeURIComponent(token) } : {};
};

let refreshPromise = null;
let accessGeneration = 0;
let authTransition = false;
let activeWorkspaceId = null;

const authChannel = "BroadcastChannel" in window
    ? new BroadcastChannel("marquest-auth")
    : null;

/** Notify sibling tabs after the shared authentication cookies change. */
export const broadcastSessionChange = () => {
    authChannel?.postMessage({ type: "session-changed" });
};

/** Let the auth screen keep this client in sync with its current UI state. */
export const setActiveWorkspaceId = (workspaceId) => {
    activeWorkspaceId = workspaceId ? String(workspaceId) : null;
};

export const setAuthTransition = (value) => {
    authTransition = Boolean(value);
};

export const isAuthTransition = () => authTransition;

/** Wait for an in-flight rotation before revoking the current refresh-token family. */
export const waitForRefresh = () => refreshPromise ? refreshPromise.catch(() => {}) : Promise.resolve();

/** Subscribe to session changes broadcast by another tab in this browser profile. */
export const subscribeSessionChanges = (callback) => {
    authChannel?.addEventListener("message", (event) => {
        if (event.data?.type === "session-changed") {
            void callback();
        }
    });
};

/**
 * Rotate a refresh token only once, even when several requests receive 401
 * together. All waiting requests share the same promise.
 */
const refreshSession = () => {
    if (!refreshPromise) {
        refreshPromise = fetch("/api/auth/refresh", {
            method: "POST",
            credentials: "same-origin",
            headers: csrfHeaders()
        }).then((response) => {
            if (!response.ok) throw new Error("Session refresh failed.");
            accessGeneration += 1;
            return response;
        }).finally(() => {
            refreshPromise = null;
        });
    }

    return refreshPromise;
};

/** Send a JSON API request, refreshing the shared browser session when needed. */
export const request = async (url, options = {}) => {
    const method = String(options.method || "GET").toUpperCase();
    const headers = {
        "Content-Type": "application/json",
        ...(options.headers || {})
    };

    // This header detects a stale tab; the server still trusts only the signed JWT.
    if (activeWorkspaceId && url.startsWith("/api/") && !url.startsWith("/api/auth/")) {
        headers["x-marquest-workspace-id"] = activeWorkspaceId;
    }

    const csrfToken = readCookie("mq_csrf");
    if (!["GET", "HEAD", "OPTIONS"].includes(method) && csrfToken) {
        headers["x-csrf-token"] ||= decodeURIComponent(csrfToken);
    }

    const send = () => fetch(url, {
        ...options,
        credentials: "same-origin",
        headers
    });

    const generationAtStart = accessGeneration;
    let response = await send();

    // Auth endpoints handle their own 401 responses; refreshing them would recurse.
    if (
        response.status === 401 &&
        !url.startsWith("/api/auth/") &&
        !authTransition
    ) {
        if (generationAtStart === accessGeneration) {
            try {
                await refreshSession();
            } catch {
                window.dispatchEvent(new CustomEvent("marquest:unauthorized"));
            }
        }

        // Another request may have rotated the cookie while this request was waiting.
        if (generationAtStart !== accessGeneration) {
            response = await send();
        }
    }

    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.success === false) {
        throw new Error(result.message || "Something went wrong. Please try again.");
    }

    return result;
};

// The existing creator and campaign modules share this one request function.
window.marquestRequest = request;
