import {
    escapeHtml,
    formatDate,
    showToast
} from "../shared/ui.js";

const API_BASE = "/api/creators";

/**
 * Own the creator email composer, send lifecycle, retries, and history.
 * The module uses a generation token so a late response cannot render one
 * creator's history in another creator's composer after fast navigation.
 */
export const createCreatorEmailUI = ({ request, onSent }) => {
    let activeHistory = [];
    let activeCreatorId = null;
    let idempotencyKey = null;
    let idempotencyPayload = null;
    let sending = false;
    let modalGeneration = 0;

    const createRequestKey = () => {
        if (crypto.randomUUID) return crypto.randomUUID();

        const bytes = crypto.getRandomValues(new Uint8Array(16));
        return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    };

    const renderHistory = (messages) => {
        if (!messages.length) {
            return '<div class="email-history-empty">No emails sent to this creator yet.</div>';
        }

        return messages.map((email) => {
            const label = email.status === "sent"
                ? "Sent from Gmail"
                : email.status === "pending"
                    ? "Check Gmail Sent"
                    : "Failed";
            const statusClass = email.status === "sent"
                ? "is-sent"
                : email.status === "pending"
                    ? "is-pending"
                    : "is-failed";
            const currentUserId = document.querySelector(".app-shell")?.dataset.accountId || "";
            // Message history is shared within the workspace, but only its original
            // sender can safely retry it with the same sender identity and key.
            const canRetry = email.status === "failed" &&
                String(email.sender?.id || "") === currentUserId;

            return '<article class="email-history-item">' +
                '<div class="email-history-top"><strong>' + escapeHtml(email.subject) + '</strong><span class="email-status ' + statusClass + '">' + label + '</span></div>' +
                '<p>' + escapeHtml(email.messageText) + '</p>' +
                '<div class="email-history-meta"><span>' + formatDate(email.sentAt || email.createdAt) + '</span><span>From: ' + escapeHtml(email.fromAddress || email.replyToEmail) + '</span></div>' +
                (email.failureReason ? '<div class="email-failure">' + escapeHtml(email.failureReason) + '</div>' : '') +
                (canRetry
                    ? '<button class="text-link" type="button" data-email-retry="' + escapeHtml(email.id) + '">Load message for safe retry</button>'
                    : '') +
            '</article>';
        }).join("");
    };

    const loadHistory = async (creatorId = activeCreatorId, generation = modalGeneration) => {
        if (!creatorId) return;

        const response = await request(
            API_BASE + "/" + encodeURIComponent(creatorId) + "/emails"
        );

        // Ignore an older history response if the modal has changed since it began.
        if (generation !== modalGeneration || activeCreatorId !== creatorId) return;

        activeHistory = Array.isArray(response.data) ? response.data : [];
        const history = document.getElementById("creatorEmailHistory");

        if (history) {
            history.innerHTML = renderHistory(activeHistory);
        }
    };

    const close = ({ force = false } = {}) => {
        // A user must not close and reopen a new draft while the outcome of the
        // current send is unknown. Session reset may force-close the UI safely.
        if (sending && !force) return false;

        modalGeneration += 1;
        document.getElementById("creatorEmailModal")?.remove();
        document.body.style.overflow = "";
        activeCreatorId = null;
        activeHistory = [];

        if (!sending) {
            idempotencyKey = null;
            idempotencyPayload = null;
        }

        return true;
    };

    const open = async (creator) => {
        if (!creator?._id) return;

        if (sending) {
            showToast("An email is still being processed. Wait for its result before opening another composer.", "error");
            return;
        }

        close();
        const generation = ++modalGeneration;
        activeCreatorId = String(creator._id);

        const hasEmail = Boolean(String(creator.email || "").trim());
        const appShell = document.querySelector(".app-shell");
        const gmailConnected = appShell?.dataset.gmailConnected === "true";
        const gmailEmail = appShell?.dataset.gmailEmail || "";
        const canSend = hasEmail && gmailConnected;

        const modal = document.createElement("div");
        modal.className = "modal-backdrop";
        modal.id = "creatorEmailModal";
        modal.innerHTML =
            '<section class="creator-modal email-composer-modal" role="dialog" aria-modal="true" aria-labelledby="creatorEmailTitle">' +
                '<div class="modal-header"><div><div class="eyebrow">CREATOR OUTREACH</div><h2 id="creatorEmailTitle">Email ' + escapeHtml(creator.name) + '</h2><p>Write a personal message and keep its history with this creator.</p></div><button class="icon-button" type="button" data-email-close aria-label="Close dialog">×</button></div>' +
                '<div class="email-account-context"><span>From</span><strong>' + escapeHtml(gmailEmail || "Gmail not connected") + '</strong><span>To ' + escapeHtml(creator.email || "No email address added") + '</span></div>' +
                (!hasEmail ? '<p class="email-sending-note">Add an email address to this creator before sending. You can still review the previous email history below.</p>' : '') +
                (!gmailConnected ? '<p class="email-sending-note">Connect your Gmail account using the button in the top bar. Your messages will be sent from your own address.</p>' : '') +
                '<form id="creatorEmailForm" novalidate>' +
                    '<label class="field"><span>Subject</span><input name="subject" maxlength="180" required value="A quick note about ' + escapeHtml(creator.name) + '"' + (!canSend ? " disabled" : "") + '></label>' +
                    '<label class="field"><span>Message</span><textarea name="message" rows="7" maxlength="10000" required placeholder="Hi ' + escapeHtml(creator.name) + ',"' + (!canSend ? " disabled" : "") + '></textarea></label>' +
                    '<p class="email-sending-note">This message is sent directly from your connected Gmail account and appears in Gmail Sent.</p>' +
                    '<div class="campaign-form-error" id="creatorEmailError" role="alert"></div>' +
                    '<div class="modal-footer"><span class="modal-required">One-to-one outreach</span><div class="modal-actions"><button class="button button-ghost" type="button" data-email-close>Close</button><button class="button button-primary" type="submit" id="sendCreatorEmailButton"' + (!canSend ? " disabled" : "") + '>Send from Gmail ↗</button></div></div>' +
                '</form>' +
                '<div class="email-history-section"><div class="email-history-heading"><h3>Email history</h3><span>Latest 50 messages</span></div><div class="email-history-list" id="creatorEmailHistory"><div class="email-history-empty">Loading email history...</div></div></div>' +
            '</section>';

        document.body.append(modal);
        document.body.style.overflow = "hidden";

        modal.querySelector('[name="message"]').disabled = !canSend;
        if (canSend) modal.querySelector('[name="message"]').focus();

        try {
            await loadHistory(activeCreatorId, generation);
        } catch (error) {
            if (generation !== modalGeneration) return;
            const history = document.getElementById("creatorEmailHistory");
            if (history) history.textContent = "Email history could not be loaded: " + error.message;
        }
    };

    const loadRetryDraft = (messageId) => {
        const pendingOrFailed = activeHistory.find((item) =>
            item.id === messageId && item.status === "failed"
        );
        const form = document.getElementById("creatorEmailForm");

        if (!pendingOrFailed || !form) return;

        form.elements.subject.value = pendingOrFailed.subject;
        form.elements.message.value = pendingOrFailed.messageText;
        idempotencyKey = pendingOrFailed.idempotencyKey;
        idempotencyPayload = JSON.stringify({
            subject: pendingOrFailed.subject,
            message: pendingOrFailed.messageText
        });

        showToast("Gmail rejected the previous message. Review it, then retry.");
    };

    const send = async (event) => {
        event.preventDefault();
        if (sending || !activeCreatorId) return;

        const form = event.currentTarget;
        const creatorId = activeCreatorId;
        const generation = modalGeneration;
        const subject = String(form.elements.subject.value || "").trim();
        const message = String(form.elements.message.value || "").trim();
        const errorBox = document.getElementById("creatorEmailError");
        const button = document.getElementById("sendCreatorEmailButton");

        errorBox.textContent = "";
        if (!subject || !message) {
            errorBox.textContent = "Add both a subject and a message before sending.";
            return;
        }

        const payload = { subject, message };
        const payloadFingerprint = JSON.stringify(payload);

        // A changed draft is a new operation; an unchanged retry reuses its key.
        if (!idempotencyKey || idempotencyPayload !== payloadFingerprint) {
            idempotencyKey = createRequestKey();
            idempotencyPayload = payloadFingerprint;
        }

        const requestKey = idempotencyKey;
        sending = true;
        button.disabled = true;
        button.textContent = "Sending...";
        document.querySelectorAll("#creatorEmailModal [data-email-close]").forEach((control) => {
            control.disabled = true;
        });

        try {
            const response = await request(
                API_BASE + "/" + encodeURIComponent(creatorId) + "/emails",
                {
                    method: "POST",
                    headers: { "Idempotency-Key": requestKey },
                    body: JSON.stringify(payload)
                }
            );

            // Even if the user was signed out while the request was in flight,
            // never make an accepted email look unsent or offer a fresh-key retry.
            if (generation !== modalGeneration || activeCreatorId !== creatorId) {
                showToast(response.message || "Email accepted by the provider.");
                return;
            }

            idempotencyKey = null;
            idempotencyPayload = null;
            form.elements.message.value = "";
            showToast(response.message || "Email accepted by the provider.");

            try {
                await loadHistory(creatorId, generation);
                if (generation === modalGeneration && activeCreatorId === creatorId) {
                    await onSent?.();
                }
            } catch (refreshError) {
                showToast("Email was accepted, but the latest view could not refresh: " + refreshError.message, "error");
            }
        } catch (error) {
            if (generation === modalGeneration && activeCreatorId === creatorId) {
                errorBox.textContent = error.message;
                showToast(error.message, "error");
            }
        } finally {
            sending = false;

            if (generation === modalGeneration && activeCreatorId === creatorId) {
                const currentButton = document.getElementById("sendCreatorEmailButton");
                if (currentButton) {
                    currentButton.disabled = false;
                    currentButton.textContent = "Send from Gmail ↗";
                }
                document.querySelectorAll("#creatorEmailModal [data-email-close]").forEach((control) => {
                    control.disabled = false;
                });
            } else {
                // A forced session close invalidates the compose UI but not an
                // in-flight provider call. Drop the in-memory draft after it ends.
                idempotencyKey = null;
                idempotencyPayload = null;
            }
        }
    };

    // Delegate events because the composer is created dynamically for each creator.
    document.addEventListener("click", (event) => {
        if (event.target.closest("[data-email-close]") || event.target.id === "creatorEmailModal") {
            close();
            return;
        }

        const retryButton = event.target.closest("[data-email-retry]");
        if (retryButton) loadRetryDraft(retryButton.dataset.emailRetry);
    });

    document.addEventListener("submit", (event) => {
        if (event.target.id === "creatorEmailForm") {
            void send(event);
        }
    });

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && document.getElementById("creatorEmailModal")) {
            close();
        }
    });

    return {
        open,
        close: (options) => close(options)
    };
};
