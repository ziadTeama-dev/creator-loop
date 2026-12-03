import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { EmailMessage } from "../src/model/emailMessage.mjs";
import { HttpError } from "../src/utils/httpError.mjs";
import {
    getEmailReplyToAddress,
    isEmailProviderConfigured,
    sendWithResend
} from "../src/providers/email/resendProvider.mjs";
import { buildOutreachEmailHtml } from "../src/utils/emailTemplate.mjs";

const restoreEnvironment = (previous) => {
    for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
};

const withEmailEnvironment = async (values, callback) => {
    const keys = Object.keys(values);
    const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));

    Object.assign(process.env, values);

    try {
        return await callback();
    } finally {
        restoreEnvironment(previous);
    }
};

test("email history schema requires creator, workspace, sender, and message fields", async () => {
    const workspaceId = new mongoose.Types.ObjectId();
    const creatorId = new mongoose.Types.ObjectId();
    const senderUserId = new mongoose.Types.ObjectId();

    const message = new EmailMessage({
        workspaceId,
        creator: creatorId,
        senderUser: senderUserId,
        idempotencyKey: "compose-request-123",
        recipientEmail: "creator@example.com",
        replyToEmail: "outreach@example.com",
        fromAddress: "MarQuest <hello@example.com>",
        subject: "A quick introduction",
        messageText: "Hello there"
    });

    assert.equal(message.status, "pending");
    assert.equal(message.provider, "resend");
    await assert.doesNotReject(message.validate());
});

test("email history has unique workspace idempotency and creator timeline indexes", () => {
    const indexes = EmailMessage.schema.indexes();

    assert.ok(indexes.some(([fields, options]) =>
        fields.workspaceId === 1 &&
        fields.idempotencyKey === 1 &&
        options.unique === true
    ));

    assert.ok(indexes.some(([fields]) =>
        fields.workspaceId === 1 &&
        fields.creator === 1 &&
        fields.createdAt === -1
    ));
});

test("email history rejects unsupported delivery states", async () => {
    const message = new EmailMessage({
        workspaceId: new mongoose.Types.ObjectId(),
        creator: new mongoose.Types.ObjectId(),
        senderUser: new mongoose.Types.ObjectId(),
        idempotencyKey: "compose-request-456",
        recipientEmail: "creator@example.com",
        replyToEmail: "outreach@example.com",
        fromAddress: "MarQuest <hello@example.com>",
        subject: "A quick introduction",
        messageText: "Hello there",
        status: "delivered"
    });

    await assert.rejects(message.validate(), (error) => {
        assert.ok(error.errors.status);
        return true;
    });
});

test("reply address defaults to the mailbox parsed from the sender identity", async () => {
    await withEmailEnvironment({
        EMAIL_FROM: "MarQuest <Hello@Example.com>",
        EMAIL_REPLY_TO: ""
    }, async () => {
        assert.equal(getEmailReplyToAddress(), "hello@example.com");
    });
});

test("an explicitly configured deployment reply mailbox takes precedence", async () => {
    await withEmailEnvironment({
        EMAIL_FROM: "MarQuest <hello@example.com>",
        EMAIL_REPLY_TO: "Outreach <team@example.net>"
    }, async () => {
        assert.equal(getEmailReplyToAddress(), "team@example.net");
    });
});

test("invalid reply mailbox configuration fails closed", async () => {
    await withEmailEnvironment({
        EMAIL_FROM: "MarQuest",
        EMAIL_REPLY_TO: "not-an-email"
    }, async () => {
        assert.throws(() => getEmailReplyToAddress(), (error) => {
            assert.ok(error instanceof HttpError);
            assert.equal(error.statusCode, 503);
            return true;
        });
    });
});

test("provider sends only through the server API key and includes the idempotency key", async () => {
    await withEmailEnvironment({
        RESEND_API_KEY: "re_test_server_only_secret",
        EMAIL_FROM: "MarQuest <hello@example.com>"
    }, async () => {
        let capturedUrl;
        let capturedOptions;

        const result = await sendWithResend({
            to: "creator@example.net",
            replyTo: "outreach@example.com",
            subject: "A quick hello",
            text: "Hello!",
            html: "<p>Hello!</p>",
            idempotencyKey: "marquest-workspace-request-123"
        }, {
            fetchImpl: async (url, options) => {
                capturedUrl = url;
                capturedOptions = options;
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({ id: "resend-message-123" })
                };
            }
        });

        assert.equal(capturedUrl, "https://api.resend.com/emails");
        assert.equal(capturedOptions.headers.Authorization, "Bearer re_test_server_only_secret");
        assert.equal(capturedOptions.headers["Idempotency-Key"], "marquest-workspace-request-123");
        assert.deepEqual(JSON.parse(capturedOptions.body), {
            from: "MarQuest <hello@example.com>",
            to: ["creator@example.net"],
            reply_to: "outreach@example.com",
            subject: "A quick hello",
            text: "Hello!",
            html: "<p>Hello!</p>"
        });
        assert.deepEqual(result, { id: "resend-message-123" });
    });
});

test("provider refuses to send without server credentials", async () => {
    await withEmailEnvironment({
        RESEND_API_KEY: "",
        EMAIL_FROM: "MarQuest <hello@example.com>"
    }, async () => {
        assert.equal(isEmailProviderConfigured(), false);
        await assert.rejects(
            sendWithResend({
                to: "creator@example.net",
                replyTo: "outreach@example.com",
                subject: "Hello",
                text: "Hello",
                html: "<p>Hello</p>",
                idempotencyKey: "test-key-123"
            }),
            (error) => error.statusCode === 503
        );
    });
});

test("provider errors do not expose server credentials or raw upstream bodies", async () => {
    await withEmailEnvironment({
        RESEND_API_KEY: "re_sensitive_key",
        EMAIL_FROM: "MarQuest <hello@example.com>"
    }, async () => {
        await assert.rejects(
            sendWithResend({
                to: "creator@example.net",
                replyTo: "outreach@example.com",
                subject: "Hello",
                text: "Hello",
                html: "<p>Hello</p>",
                idempotencyKey: "test-key-456"
            }, {
                fetchImpl: async () => ({
                    ok: false,
                    status: 403,
                    json: async () => ({ message: "re_sensitive_key was rejected" })
                })
            }),
            (error) => {
                assert.equal(error.statusCode, 502);
                assert.equal(error.message.includes("re_sensitive_key"), false);
                return true;
            }
        );
    });
});

test("network failures return a safe retryable provider error", async () => {
    await withEmailEnvironment({
        RESEND_API_KEY: "re_test_key",
        EMAIL_FROM: "MarQuest <hello@example.com>"
    }, async () => {
        await assert.rejects(
            sendWithResend({
                to: "creator@example.net",
                replyTo: "outreach@example.com",
                subject: "Hello",
                text: "Hello",
                html: "<p>Hello</p>",
                idempotencyKey: "test-key-789"
            }, {
                fetchImpl: async () => {
                    throw new Error("internal network address and secret");
                }
            }),
            (error) => {
                assert.equal(error.statusCode, 503);
                assert.equal(error.message.includes("internal network"), false);
                return true;
            }
        );
    });
});

test("plain-text email content is safely escaped before HTML conversion", () => {
    const html = buildOutreachEmailHtml(
        "<script>alert('x')</script>\nHello & welcome",
        "Alex <admin>"
    );

    assert.ok(html.includes("&lt;script&gt;alert(&#039;x&#039;)&lt;/script&gt;"));
    assert.ok(html.includes("Hello &amp; welcome"));
    assert.ok(html.includes("Alex &lt;admin&gt;"));
    assert.equal(html.includes("<script>"), false);
});
