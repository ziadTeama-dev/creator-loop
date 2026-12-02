import {
    escapeHtml,
    formatDate,
    showToast
} from "../shared/ui.js";

const API_BASE = "/api/creators";

/**
 * Own the creator email modal, sending lifecycle, and message history.
 * Workspace navigation and creator CRUD remain in app.js.
 */
export const createCreatorEmailUI = ({ request, onSent }) => {
    let activeHistory = [];
    let activeCreatorId = null;
    let idempotencyKey = null;
    let idempotencyPayload = null;
    let sending = false;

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
                ? "Accepted by provider"
                : email.status === "pending"
                    ? "Processing"
                    : "Failed";
            const statusClass = email.status === "sent"
                ? "is-sent"
                : email.status === "pending"
                    ? "is-pending"
                    : "is-failed";

            return '<article class="email-history-item">' +
                '<div class="email-history-top"><strong>' + escapeHtml(email.subject) + '</strong><span class="email-status ' + statusClass + '">' + label + '</span></div>' +
                '<p>' + escapeHtml(email.messageText) + '</p>' +
                '<div class="email-history-meta"><span>' + formatDate(email.sentAt || email.createdAt) + '</span><span>Reply-To: ' + escapeHtml(email.replyToEmail) + '</span></div>' +
                (email.failureReason ? '<div class="email-failure">' + escapeHtml(email.failureReason) + '</div>' : '') +
                (email.status === "failed"
                    ? '<button class="text-link" type="button" data-email-retry="' + escapeHtml(email.id) + '">Load failed message to retry</button>'
                    : '') +
            '</article>';
        }).join("");
    };

    const loadHistory = async () => {
        if (!activeCreatorId) return;

        const response = await request(
            API_BASE + "/" + encodeURIComponent(activeCreatorId) + "/emails"
        );

        activeHistory = Array.isArray(response.data) ? response.data : [];
        const history = document.getElementById("creatorEmailHistory");

        if (history) {
            history.innerHTML = renderHistory(activeHistory);
        }
    };

    const close = () => {
        document.getElementById("creatorEmailModal")?.remove();
        document.body.style.overflow = "";
        activeCreatorId = null;
        activeHistory = [];
        idempotencyKey = null;
        idempotencyPayload = null;
        sending = false;
    };

    const open = async (creator) => {
        if (!creator?._id) return;

        close();
        activeCreatorId = String(creator._id);

        const hasEmail = Boolean(String(creator.email || "").trim());
        const accountEmail = document.querySelector(".app-shell")?.dataset.accountEmail || "your signed-in account";

        const modal = document.createElement("div");
        modal.className = "modal-backdrop";
        modal.id = "creatorEmailModal";
        modal.innerHTML =
            '<section class="creator-modal email-composer-modal" role="dialog" aria-modal="true" aria-labelledby="creatorEmailTitle">' +
                '<div class="modal-header"><div><div class="eyebrow">CREATOR OUTREACH</div><h2 id="creatorEmailTitle">Email ' + escapeHtml(creator.name) + '</h2><p>Write a personal message and keep its history with this creator.</p></div><button class="icon-button" type="button" data-email-close aria-label="Close dialog">×</button></div>' +
                '<div class="email-account-context"><span>To</span><strong>' + escapeHtml(creator.email || "No email address added") + '</strong><span>Replies go to ' + escapeHtml(accountEmail) + '</span></div>' +
                (!hasEmail ? '<p class="email-sending-note">Add an email address to this creator before sending. You can still review the previous email history below.</p>' : '') +
                '<form id="creatorEmailForm" novalidate>' +
                    '<label class="field"><span>Subject</span><input name="subject" maxlength="180" required value="A quick note about ' + escapeHtml(creator.name) + '"' + (!hasEmail ? " disabled" : "") + '></label>' +
                    '<label class="field"><span>Message</span><textarea name="message" rows="7" maxlength="10000" required placeholder="Hi ' + escapeHtml(creator.name) + ',"></textarea></label>' +
                    '<p class="email-sending-note">Sent through MarQuest’s verified sender. Provider acceptance does not guarantee inbox delivery.</p>' +
                    '<div class="campaign-form-error" id="creatorEmailError" role="alert"></div>' +
                    '<div class="modal-footer"><span class="modal-required">One-to-one outreach</span><div class="modal-actions"><button class="button button-ghost" type="button" data-email-close>Close</button><button class="button button-primary" type="submit" id="sendCreatorEmailButton"' + (!hasEmail ? " disabled" : "") + '>Send email ↗</button></div></div>' +
                '</form>' +
                '<div class="email-history-section"><div class="email-history-heading"><h3>Email history</h3><span>Latest 50 messages</span></div><div class="email-history-list" id="creatorEmailHistory"><div class="email-history-empty">Loading email history...</div></div></div>' +
            '</section>';

        document.body.append(modal);
        document.body.style.overflow = "hidden";

        modal.querySelector('[name="message"]').disabled = !hasEmail;
        if (hasEmail) modal.querySelector('[name="message"]').focus();

        try {
            await loadHistory();
        } catch (error) {
            const history = document.getElementById("creatorEmailHistory");
            if (history) history.textContent = "Email history could not be loaded: " + error.message;
        }
    };

    const loadFailedDraft = (messageId) => {
        const failed = activeHistory.find((item) => item.id === messageId);
        const form = document.getElementById("creatorEmailForm");

        if (!failed || !form) return;

        form.elements.subject.value = failed.subject;
        form.elements.message.value = failed.messageText;
        idempotencyKey = failed.idempotencyKey;
        idempotencyPayload = JSON.stringify({
            subject: failed.subject,
            message: failed.messageText
        });

        showToast("Failed message loaded. Review it, then send again.");
    };

    const send = async (event) => {
        event.preventDefault();
        if (sending || !activeCreatorId) return;

        const form = event.currentTarget;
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

        // A changed draft is a new send operation; an unchanged retry reuses its key.
        if (!idempotencyKey || idempotencyPayload !== payloadFingerprint) {
            idempotencyKey = createRequestKey();
            idempotencyPayload = payloadFingerprint;
        }

        sending = true;
        button.disabled = true;
        button.textContent = "Sending...";

        try {
            const response = await request(
                API_BASE + "/" + encodeURIComponent(activeCreatorId) + "/emails",
                {
                    method: "POST",
                    headers: { "Idempotency-Key": idempotencyKey },
                    body: JSON.stringify(payload)
                }
            );

            // The server confirmed provider acceptance. Clear the draft before
            // secondary refreshes so a UI refresh failure can never cause a resend.
            idempotencyKey = null;
            idempotencyPayload = null;
            form.elements.message.value = "";
            showToast(response.message || "Email accepted by provider.");

            try {
                await loadHistory();
                await onSent?.();
            } catch (refreshError) {
                showToast("Email was accepted, but the workspace view could not refresh: " + refreshError.message, "error");
            }
        } catch (error) {
            errorBox.textContent = error.message;
            showToast(error.message, "error");
        } finally {
            sending = false;
            const currentButton = document.getElementById("sendCreatorEmailButton");
            if (currentButton) {
                currentButton.disabled = false;
                currentButton.textContent = "Send email ↗";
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
        if (retryButton) loadFailedDraft(retryButton.dataset.emailRetry);
    });

    document.addEventListener("submit", (event) => {
        if (event.target.id === "creatorEmailForm") {
            void send(event);
        }
    });

    return { open, close };
};
