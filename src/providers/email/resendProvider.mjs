import { HttpError } from "../../utils/httpError.mjs";

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Replies must go to a mailbox controlled by the MarQuest deployment.
 * Never use an unverified user-supplied account email as Reply-To.
 */
export const getEmailReplyToAddress = () => {
    const configuredAddress = process.env.EMAIL_REPLY_TO || process.env.EMAIL_FROM || "";
    const bracketedAddress = configuredAddress.match(/<([^<>]+)>/);
    const address = (bracketedAddress?.[1] || configuredAddress).trim().toLowerCase();

    if (address.length > 254 || !EMAIL_PATTERN.test(address)) {
        throw new HttpError(
            503,
            "Configure EMAIL_REPLY_TO or a valid EMAIL_FROM address on the server."
        );
    }

    return address;
};

export const isEmailProviderConfigured = () =>
    Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

/**
 * Send one email through Resend's REST API.
 * The API key stays on the server; the browser never receives provider secrets.
 */
export const sendWithResend = async ({
    to,
    replyTo,
    subject,
    text,
    html,
    idempotencyKey
}, options = {}) => {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.EMAIL_FROM;

    if (!apiKey || !from) {
        throw new HttpError(
            503,
            "Email sending is not configured. Set RESEND_API_KEY and EMAIL_FROM on the server."
        );
    }

    const fetchImpl = options.fetchImpl || fetch;

    let response;
    try {
        response = await fetchImpl(RESEND_ENDPOINT, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${apiKey}`,
                "Content-Type": "application/json",
                "Idempotency-Key": idempotencyKey
            },
            body: JSON.stringify({
                from,
                to: [to],
                reply_to: replyTo,
                subject,
                text,
                html
            }),
            signal: AbortSignal.timeout(15000)
        });
    } catch (error) {
        // Do not expose network details or secrets to the browser.
        throw new HttpError(
            503,
            error.name === "TimeoutError"
                ? "The email provider timed out. You can safely retry this message."
                : "The email provider could not be reached. Please try again."
        );
    }

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
        if (response.status === 429) {
            throw new HttpError(429, "The email provider is rate limiting requests. Try again shortly.");
        }

        if ([401, 403].includes(response.status)) {
            throw new HttpError(
                502,
                "The email provider rejected the sender. Check your API key and verified sending domain."
            );
        }

        throw new HttpError(
            502,
            "The email provider could not accept this message. Check its dashboard for details."
        );
    }

    if (!result.id) {
        throw new HttpError(502, "The email provider returned an unexpected response.");
    }

    return { id: String(result.id) };
};
