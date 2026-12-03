import { randomUUID } from "node:crypto";
import { HttpError } from "../../utils/httpError.mjs";
import { decryptSecret, encryptSecret } from "../../security/tokenEncryption.mjs";
import { refreshGoogleAccessToken } from "../../services/gmailOAuthService.mjs";

const GMAIL_SEND_ENDPOINT = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";

const encodeHeader = (value) => {
    const clean = String(value || "").replace(/[\r\n]+/g, " ").trim();
    return /[^\x20-\x7E]/.test(clean)
        ? "=?UTF-8?B?" + Buffer.from(clean, "utf8").toString("base64") + "?="
        : clean;
};

const encodeBody = (value) => Buffer.from(String(value || ""), "utf8").toString("base64");

export const buildGmailRawMessage = ({ fromName, fromEmail, to, subject, text, html }) => {
    const boundary = "marquest_" + randomUUID().replaceAll("-", "");
    const headers = [
        "From: " + encodeHeader(fromName) + " <" + fromEmail + ">",
        "To: " + to,
        "Reply-To: " + fromEmail,
        "Subject: " + encodeHeader(subject),
        "MIME-Version: 1.0",
        'Content-Type: multipart/alternative; boundary="' + boundary + '"'
    ];

    const body = [
        "--" + boundary,
        "Content-Type: text/plain; charset=UTF-8",
        "Content-Transfer-Encoding: base64",
        "",
        encodeBody(text),
        "--" + boundary,
        "Content-Type: text/html; charset=UTF-8",
        "Content-Transfer-Encoding: base64",
        "",
        encodeBody(html),
        "--" + boundary + "--",
        ""
    ].join("\r\n");

    return Buffer.from(headers.join("\r\n") + "\r\n\r\n" + body, "utf8")
        .toString("base64url");
};

/**
 * Send through the signed-in user's Gmail account.
 * A transport timeout is treated as an unknown outcome because Gmail may have
 * accepted the message before the connection failed.
 */
export const sendWithGmail = async ({
    connection,
    fromName,
    to,
    subject,
    text,
    html
}, options = {}) => {
    const fetchImpl = options.fetchImpl || fetch;
    const refreshToken = decryptSecret(connection.refreshTokenEncrypted);
    const tokens = await refreshGoogleAccessToken(refreshToken, { fetchImpl });

    if (tokens.refresh_token) {
        connection.refreshTokenEncrypted = encryptSecret(tokens.refresh_token);
        await connection.save();
    }

    let response;
    try {
        response = await fetchImpl(GMAIL_SEND_ENDPOINT, {
            method: "POST",
            headers: {
                Authorization: "Bearer " + tokens.access_token,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                raw: buildGmailRawMessage({
                    fromName,
                    fromEmail: connection.email,
                    to,
                    subject,
                    text,
                    html
                })
            }),
            signal: AbortSignal.timeout(20000)
        });
    } catch {
        const error = new HttpError(
            503,
            "Gmail's send result could not be confirmed. Check your Gmail Sent folder before trying again."
        );
        error.deliveryUnknown = true;
        throw error;
    }

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
        if (response.status >= 500) {
            const error = new HttpError(
                503,
                "Gmail's send result is uncertain. Check your Gmail Sent folder before trying again."
            );
            error.deliveryUnknown = true;
            throw error;
        }

        if (response.status === 401) {
            const error = new HttpError(409, "Gmail authorization is no longer valid. Reconnect your Gmail account.");
            error.code = "GMAIL_REAUTH_REQUIRED";
            throw error;
        }

        if (response.status === 429) {
            throw new HttpError(429, "Gmail is temporarily rate limiting sends. Try again later.");
        }

        // A completed HTTP rejection means Gmail did not accept this API request.
        throw new HttpError(
            response.status === 403 ? 403 : 502,
            "Gmail rejected the message. Check the account's sending limits and try again."
        );
    }

    if (!result.id) {
        const error = new HttpError(
            503,
            "Gmail returned an unexpected result. Check your Gmail Sent folder before trying again."
        );
        error.deliveryUnknown = true;
        throw error;
    }

    return {
        id: String(result.id),
        threadId: String(result.threadId || "")
    };
};
