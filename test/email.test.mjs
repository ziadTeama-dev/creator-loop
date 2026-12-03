import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { EmailMessage } from "../src/model/emailMessage.mjs";
import { GmailConnection } from "../src/model/gmailConnection.mjs";
import { GmailOAuthState } from "../src/model/gmailOAuthState.mjs";
import { HttpError } from "../src/utils/httpError.mjs";
import {
    buildGmailAuthorizationUrl,
    createPkcePair,
    createOAuthState,
    GMAIL_SEND_SCOPE,
    hashOAuthState,
    refreshGoogleAccessToken,
    statesMatch
} from "../src/services/gmailOAuthService.mjs";
import {
    decryptSecret,
    encryptSecret
} from "../src/security/tokenEncryption.mjs";
import { sendWithGmail, buildGmailRawMessage } from "../src/providers/email/gmailProvider.mjs";
import { buildOutreachEmailHtml } from "../src/utils/emailTemplate.mjs";

const withEnvironment = async (values, callback) => {
    const keys = Object.keys(values);
    const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));

    Object.assign(process.env, values);

    try {
        return await callback();
    } finally {
        for (const [key, value] of Object.entries(previous)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
};

const gmailEnvironment = () => ({
    GOOGLE_CLIENT_ID: "marquest-test-client.apps.googleusercontent.com",
    GOOGLE_CLIENT_SECRET: "test-google-client-secret",
    GOOGLE_REDIRECT_URI: "http://localhost:3000/api/integrations/gmail/callback",
    GMAIL_TOKEN_ENCRYPTION_KEY: randomBytes(32).toString("base64")
});

const jsonResponse = (payload, status = 200) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload
});

test("EmailMessage defaults to Gmail while retaining legacy Resend history support", async () => {
    const message = new EmailMessage({
        workspaceId: new mongoose.Types.ObjectId(),
        creator: new mongoose.Types.ObjectId(),
        senderUser: new mongoose.Types.ObjectId(),
        idempotencyKey: "gmail-compose-123",
        recipientEmail: "creator@example.com",
        replyToEmail: "ziad@gmail.com",
        fromAddress: "ziad@gmail.com",
        subject: "A quick introduction",
        messageText: "Hello there"
    });

    assert.equal(message.status, "pending");
    assert.equal(message.provider, "gmail");
    await assert.doesNotReject(message.validate());

    const providerDefinition = EmailMessage.schema.path("provider");
    assert.deepEqual(providerDefinition.enumValues, ["gmail", "resend"]);
});

test("Gmail connection is unique per MarQuest user and hides the encrypted token by default", () => {
    const indexes = GmailConnection.schema.indexes();

    assert.ok(indexes.some(([fields, options]) =>
        fields.userId === 1 && options.unique === true
    ));
    assert.equal(GmailConnection.schema.path("refreshTokenEncrypted").options.select, false);
});

test("OAuth state is single-use data with an expiry index", () => {
    const indexes = GmailOAuthState.schema.indexes();

    assert.ok(indexes.some(([fields, options]) =>
        fields.expiresAt === 1 && options.expireAfterSeconds === 0
    ));
    assert.equal(GmailOAuthState.schema.path("codeVerifier").options.select, false);
});

test("refresh tokens are encrypted at rest and can be decrypted with the same key", async () => {
    await withEnvironment(gmailEnvironment(), async () => {
        const encrypted = encryptSecret("1//google-refresh-token-secret");

        assert.notEqual(encrypted, "1//google-refresh-token-secret");
        assert.match(encrypted, /^v1\./);
        assert.equal(decryptSecret(encrypted), "1//google-refresh-token-secret");
    });
});

test("encrypted Gmail tokens cannot be decrypted with a different key", async () => {
    const firstKey = randomBytes(32).toString("base64");
    const secondKey = randomBytes(32).toString("base64");

    await withEnvironment({ GMAIL_TOKEN_ENCRYPTION_KEY: firstKey }, async () => {
        const encrypted = encryptSecret("private-refresh-token");

        await withEnvironment({ GMAIL_TOKEN_ENCRYPTION_KEY: secondKey }, async () => {
            assert.throws(() => decryptSecret(encrypted), (error) => {
                assert.ok(error instanceof HttpError);
                assert.equal(error.statusCode, 500);
                return true;
            });
        });
    });
});

test("OAuth state and PKCE helpers generate unpredictable browser-bound values", () => {
    const state = createOAuthState();
    const { verifier, challenge } = createPkcePair();

    assert.ok(state.length >= 40);
    assert.ok(verifier.length >= 43);
    assert.equal(challenge, createHash("sha256").update(verifier).digest("base64url"));
    assert.equal(statesMatch(state, state), true);
    assert.equal(statesMatch(state, "different-state"), false);
    assert.equal(hashOAuthState(state).length, 64);
});

test("authorization URL requests Gmail send only, plus OpenID email identity", async () => {
    await withEnvironment(gmailEnvironment(), async () => {
        const url = new URL(buildGmailAuthorizationUrl({
            state: "single-use-state",
            codeChallenge: "pkce-challenge"
        }));

        const scopes = url.searchParams.get("scope").split(" ");

        assert.equal(url.origin, "https://accounts.google.com");
        assert.equal(url.searchParams.get("access_type"), "offline");
        assert.equal(url.searchParams.get("prompt"), "consent");
        assert.equal(url.searchParams.get("state"), "single-use-state");
        assert.equal(url.searchParams.get("code_challenge_method"), "S256");
        assert.ok(scopes.includes(GMAIL_SEND_SCOPE));
        assert.ok(scopes.includes("openid"));
        assert.ok(scopes.includes("email"));
        assert.equal(scopes.some((scope) => /gmail\.(readonly|modify|compose)/.test(scope)), false);
    });
});

test("Gmail MIME message uses the connected account as From and Reply-To", () => {
    const raw = buildGmailRawMessage({
        fromName: "Ziad Teama",
        fromEmail: "ziad@gmail.com",
        to: "creator@example.net",
        subject: "Let's collaborate",
        text: "Hello Creator",
        html: "<p>Hello Creator</p>"
    });
    const mime = Buffer.from(raw, "base64url").toString("utf8");

    assert.ok(mime.includes("From: Ziad Teama <ziad@gmail.com>"));
    assert.ok(mime.includes("To: creator@example.net"));
    assert.ok(mime.includes("Reply-To: ziad@gmail.com"));
    assert.ok(mime.includes("Subject: Let's collaborate"));
    assert.ok(mime.includes("multipart/alternative; boundary=\"marquest_"));
    assert.ok(mime.includes("Content-Type: text/plain; charset=UTF-8"));
    assert.ok(mime.includes("Content-Type: text/html; charset=UTF-8"));
    assert.ok(mime.includes(Buffer.from("Hello Creator").toString("base64")));
});

test("Gmail provider refreshes credentials then sends the MIME message through Gmail API", async () => {
    await withEnvironment(gmailEnvironment(), async () => {
        const connection = {
            email: "ziad@gmail.com",
            refreshTokenEncrypted: encryptSecret("old-refresh-token"),
            saveCalls: 0,
            async save() { this.saveCalls += 1; }
        };
        const requests = [];

        const result = await sendWithGmail({
            connection,
            fromName: "Ziad",
            to: "creator@example.net",
            subject: "A quick collaboration idea",
            text: "Hello!",
            html: "<p>Hello!</p>"
        }, {
            fetchImpl: async (url, options) => {
                requests.push({ url, options });

                if (url === "https://oauth2.googleapis.com/token") {
                    return jsonResponse({
                        access_token: "short-lived-access-token",
                        refresh_token: "rotated-refresh-token",
                        expires_in: 3600
                    });
                }

                if (url === "https://gmail.googleapis.com/gmail/v1/users/me/messages/send") {
                    return jsonResponse({ id: "gmail-message-123", threadId: "gmail-thread-456" });
                }

                throw new Error("Unexpected Google endpoint: " + url);
            }
        });

        assert.equal(requests.length, 2);
        assert.equal(requests[0].options.method, "POST");
        assert.equal(requests[1].options.headers.Authorization, "Bearer short-lived-access-token");

        const sentBody = JSON.parse(requests[1].options.body);
        const mime = Buffer.from(sentBody.raw, "base64url").toString("utf8");

        assert.ok(mime.includes("From: Ziad <ziad@gmail.com>"));
        assert.ok(mime.includes("To: creator@example.net"));
        assert.deepEqual(result, {
            id: "gmail-message-123",
            threadId: "gmail-thread-456"
        });
        assert.equal(connection.saveCalls, 1);
        assert.equal(decryptSecret(connection.refreshTokenEncrypted), "rotated-refresh-token");
    });
});

test("Gmail send network failures are marked as unknown delivery outcomes", async () => {
    await withEnvironment(gmailEnvironment(), async () => {
        let call = 0;
        const connection = {
            email: "ziad@gmail.com",
            refreshTokenEncrypted: encryptSecret("refresh-token"),
            async save() {}
        };

        await assert.rejects(
            sendWithGmail({
                connection,
                fromName: "Ziad",
                to: "creator@example.net",
                subject: "Hello",
                text: "Hello",
                html: "<p>Hello</p>"
            }, {
                fetchImpl: async () => {
                    call += 1;
                    if (call === 1) return jsonResponse({ access_token: "access-token" });
                    throw new Error("Connection reset after request");
                }
            }),
            (error) => {
                assert.equal(error.statusCode, 503);
                assert.equal(error.deliveryUnknown, true);
                assert.match(error.message, /Sent folder/i);
                return true;
            }
        );
    });
});

test("Gmail API 5xx responses are treated as unknown delivery outcomes", async () => {
    await withEnvironment(gmailEnvironment(), async () => {
        let call = 0;
        const connection = {
            email: "ziad@gmail.com",
            refreshTokenEncrypted: encryptSecret("refresh-token"),
            async save() {}
        };

        await assert.rejects(
            sendWithGmail({
                connection,
                fromName: "Ziad",
                to: "creator@example.net",
                subject: "Hello",
                text: "Hello",
                html: "<p>Hello</p>"
            }, {
                fetchImpl: async () => {
                    call += 1;
                    return call === 1
                        ? jsonResponse({ access_token: "access-token" })
                        : jsonResponse({ error: { message: "Temporary upstream failure" } }, 503);
                }
            }),
            (error) => {
                assert.equal(error.deliveryUnknown, true);
                assert.match(error.message, /Sent folder/i);
                return true;
            }
        );
    });
});

test("revoked Gmail refresh tokens require the user to reconnect", async () => {
    await withEnvironment(gmailEnvironment(), async () => {
        await assert.rejects(
            refreshGoogleAccessToken("revoked-refresh-token", {
                fetchImpl: async () => jsonResponse({ error: "invalid_grant" }, 400)
            }),
            (error) => {
                assert.equal(error.code, "GMAIL_REAUTH_REQUIRED");
                assert.equal(error.statusCode, 409);
                return true;
            }
        );
    });
});

test("HTML email content escapes untrusted text and sender names", () => {
    const html = buildOutreachEmailHtml(
        "<script>alert('x')</script>\nHello & welcome",
        "Alex <admin>"
    );

    assert.ok(html.includes("&lt;script&gt;alert(&#039;x&#039;)&lt;/script&gt;"));
    assert.ok(html.includes("Hello &amp; welcome"));
    assert.ok(html.includes("Alex &lt;admin&gt;"));
    assert.equal(html.includes("<script>"), false);
});
