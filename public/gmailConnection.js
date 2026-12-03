import { showToast } from "./js/shared/ui.js";

const BUTTON_ID = "gmailConnectionButton";

const OAUTH_MESSAGES = {
    connected: "Your Gmail account is connected.",
    cancelled: "Gmail connection was cancelled.",
    invalid_state: "The Gmail connection could not be verified. Please try again.",
    expired: "The Gmail connection link expired. Please connect again.",
    permission_missing: "MarQuest needs permission to send email from Gmail.",
    reconnect_required: "Google did not return a refresh token. Please connect Gmail again.",
    account_unavailable: "Your MarQuest account is no longer available.",
    error: "Gmail could not be connected. Please try again."
};

let statusGeneration = 0;

let connectionState = {
    connected: false,
    needsReauthorization: false,
    email: null
};

const getButton = () => document.getElementById(BUTTON_ID);

const renderButton = () => {
    const button = getButton();
    const appShell = document.querySelector(".app-shell");
    if (!button) return;

    if (appShell) {
        appShell.dataset.gmailConnected = String(connectionState.connected);
        appShell.dataset.gmailEmail = connectionState.email || "";
    }

    button.disabled = false;
    button.classList.toggle("is-connected", connectionState.connected);

    if (connectionState.connected) {
        button.textContent = "Gmail · " + connectionState.email;
        button.title = "Connected as " + connectionState.email + ". Click to disconnect.";
        button.setAttribute("aria-label", "Gmail connected as " + connectionState.email);
    } else if (connectionState.needsReauthorization) {
        button.textContent = "Reconnect Gmail";
        button.title = "Your Gmail permission needs to be renewed.";
        button.setAttribute("aria-label", "Reconnect Gmail");
    } else {
        button.textContent = "Connect Gmail";
        button.title = "Connect your personal Gmail account to send creator emails.";
        button.setAttribute("aria-label", "Connect Gmail");
    }
};

/** Load only the current user's connection status; never expose OAuth tokens. */
const refreshConnectionStatus = async () => {
    const button = getButton();
    if (!button || !window.marquestRequest) return;

    const generation = ++statusGeneration;
    button.disabled = true;
    button.textContent = "Checking Gmail...";

    try {
        const response = await window.marquestRequest("/api/integrations/gmail");
        if (generation !== statusGeneration) return;
        connectionState = {
            connected: Boolean(response.data?.connected),
            needsReauthorization: Boolean(response.data?.needsReauthorization),
            email: response.data?.email || null
        };
    } catch (error) {
        if (generation !== statusGeneration) return;
        connectionState = {
            connected: false,
            needsReauthorization: false,
            email: null
        };

        if (error.message && !/sign in|session|unauthorized/i.test(error.message)) {
            showToast(error.message, "error");
        }
    }

    renderButton();
};

/** Connect with Google's consent screen, or revoke and remove the current link. */
const handleConnectionButton = async () => {
    if (connectionState.connected) {
        const confirmed = window.confirm(
            "Disconnect " + connectionState.email + " from MarQuest? You can reconnect it at any time."
        );
        if (!confirmed) return;

        const button = getButton();
        button.disabled = true;
        button.textContent = "Disconnecting...";

        try {
            const response = await window.marquestRequest("/api/integrations/gmail", {
                method: "DELETE"
            });
            connectionState = {
                connected: false,
                needsReauthorization: false,
                email: null
            };
            renderButton();
            showToast(response.message || "Gmail disconnected.");
        } catch (error) {
            renderButton();
            showToast(error.message, "error");
        }

        return;
    }

    window.location.assign("/api/integrations/gmail/connect");
};

const handleOAuthResult = () => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("gmail");
    if (!result) return;

    url.searchParams.delete("gmail");
    window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);

    const message = OAUTH_MESSAGES[result];
    if (message) {
        showToast(message, result === "connected" ? "success" : "error");
    }
};

const resetConnectionState = () => {
    statusGeneration += 1;
    connectionState = {
        connected: false,
        needsReauthorization: false,
        email: null
    };

    const appShell = document.querySelector(".app-shell");
    if (appShell) {
        delete appShell.dataset.gmailConnected;
        delete appShell.dataset.gmailEmail;
    }

    const button = getButton();
    if (button) {
        button.disabled = true;
        button.textContent = "Connect Gmail";
        button.classList.remove("is-connected");
    }
};

const button = getButton();
button?.addEventListener("click", () => void handleConnectionButton());

window.initializeGmailConnectionUI = async () => {
    handleOAuthResult();
    await refreshConnectionStatus();
};

window.resetGmailConnectionUI = resetConnectionState;
