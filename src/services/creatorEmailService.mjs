import { EmailMessage } from "../model/emailMessage.mjs";
import { GmailConnection } from "../model/gmailConnection.mjs";
import { creator as Creator } from "../model/creator.mjs";
import { sendWithGmail } from "../providers/email/gmailProvider.mjs";
import { decryptSecret } from "../security/tokenEncryption.mjs";
import { buildOutreachEmailHtml } from "../utils/emailTemplate.mjs";
import { HttpError } from "../utils/httpError.mjs";
import { assertObjectId } from "../utils/requestValidation.mjs";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STALE_PENDING_WINDOW_MS = 2 * 60 * 1000;
const MAX_HISTORY_ITEMS = 50;

const normalizeText = (value) => typeof value === "string" ? value.trim() : "";

const assertEmail = (value, label) => {
    if (typeof value !== "string" || value.length > 254 || !EMAIL_PATTERN.test(value)) {
        throw new HttpError(400, `A valid ${label} email address is required.`);
    }
};

/** Find a Creator only within the caller's workspace. */
const getCreatorForEmail = async (creatorId, workspaceId) => {
    assertObjectId(creatorId, "Creator");

    const creator = await Creator.findOne({ _id: creatorId, workspaceId });
    if (!creator) throw new HttpError(404, "Creator not found.");

    return creator;
};

/** Return an API-safe email history item with the original sender identity. */
const toHistoryItem = (message) => ({
    id: String(message._id),
    idempotencyKey: message.idempotencyKey,
    provider: message.provider,
    providerMessageId: message.providerMessageId,
    recipientEmail: message.recipientEmail,
    fromAddress: message.fromAddress,
    replyToEmail: message.replyToEmail,
    subject: message.subject,
    messageText: message.messageText,
    status: message.status,
    failureReason: message.failureReason,
    sentAt: message.sentAt,
    createdAt: message.createdAt,
    sender: message.senderUser
        ? {
            id: String(message.senderUser._id || message.senderUser),
            name: message.senderUser.name || "",
            email: message.senderUser.email || ""
        }
        : null
});

/**
 * Mark a Creator contacted only if it is still untouched.
 * This atomic condition prevents a delayed email from overwriting "replied".
 */
const markCreatorContacted = async (creatorId, workspaceId) => {
    try {
        await Creator.findOneAndUpdate(
            { _id: creatorId, workspaceId, status: "not_contacted" },
            {
                $set: {
                    status: "contacted",
                    contactedAt: new Date()
                }
            },
            { new: true }
        );
    } catch (error) {
        // Gmail acceptance is authoritative; this secondary update must not undo it.
        console.error("Gmail accepted the message, but Creator status could not be updated:", error.message);
    }
};

/** Get the connected Gmail account belonging to this specific MarQuest user. */
const getSenderConnection = async (senderId, workspaceId) => {
    const connection = await GmailConnection.findOne({
        userId: senderId,
        workspaceId
    }).select("+refreshTokenEncrypted");

    if (!connection) {
        throw new HttpError(409, "Connect your Gmail account before sending creator emails.");
    }

    if (connection.status !== "connected") {
        throw new HttpError(409, "Your Gmail connection needs to be renewed. Reconnect Gmail before sending.");
    }

    // Check that the stored token can still be decrypted before creating an audit record.
    decryptSecret(connection.refreshTokenEncrypted);
    return connection;
};

/**
 * Read recent email history for one Creator in this workspace.
 * History is team-visible, while the original sender is recorded on every item.
 */
export const listCreatorEmails = async (creatorId, workspaceId) => {
    const creator = await getCreatorForEmail(creatorId, workspaceId);
    const messages = await EmailMessage.find({
        creator: creator._id,
        workspaceId
    })
        .populate({ path: "senderUser", select: "name email" })
        .sort({ createdAt: -1 })
        .limit(MAX_HISTORY_ITEMS)
        .lean();

    return messages.map(toHistoryItem);
};

/**
 * Send a one-to-one email using the current user's connected Gmail account.
 *
 * The local idempotency key prevents duplicate form submissions. Gmail does not
 * expose a send idempotency key, so a network timeout remains pending until the
 * user checks Gmail Sent; automatically retrying an unknown result could duplicate
 * a message that Google already accepted.
 */
export const sendCreatorEmail = async ({
    creatorId,
    workspaceId,
    sender,
    idempotencyKey,
    subject: rawSubject,
    message: rawMessage
}) => {
    if (
        typeof idempotencyKey !== "string" ||
        idempotencyKey.length < 8 ||
        idempotencyKey.length > 128 ||
        !/^[A-Za-z0-9._:-]+$/.test(idempotencyKey)
    ) {
        throw new HttpError(400, "A valid Idempotency-Key header is required.");
    }

    assertObjectId(sender?.id, "Sender");

    const subject = normalizeText(rawSubject);
    const message = typeof rawMessage === "string" ? rawMessage.trim() : "";

    if (!subject || subject.length > 180) {
        throw new HttpError(400, "Subject must contain between 1 and 180 characters.");
    }
    if (!message || message.length > 10000) {
        throw new HttpError(400, "Message must contain between 1 and 10000 characters.");
    }

    const [creator, connection] = await Promise.all([
        getCreatorForEmail(creatorId, workspaceId),
        getSenderConnection(sender.id, workspaceId)
    ]);
    assertEmail(creator.email, "creator");

    const payloadMatches = (existing) =>
        existing.creator.equals(creator._id) &&
        existing.senderUser.equals(sender.id) &&
        existing.recipientEmail === creator.email.toLowerCase() &&
        existing.fromAddress.toLowerCase() === connection.email.toLowerCase() &&
        existing.subject === subject &&
        existing.messageText === message;

    let emailRecord = await EmailMessage.findOne({ workspaceId, idempotencyKey });

    if (emailRecord) {
        if (!payloadMatches(emailRecord)) {
            throw new HttpError(409, "This send request key was already used for different email content.");
        }

        if (emailRecord.status === "sent") {
            await markCreatorContacted(creator._id, workspaceId);
            return { message: toHistoryItem(emailRecord), duplicate: true };
        }

        if (emailRecord.status === "pending") {
            const lastAttempt = emailRecord.lastAttemptAt || emailRecord.updatedAt || emailRecord.createdAt;
            if (Date.now() - new Date(lastAttempt).getTime() < STALE_PENDING_WINDOW_MS) {
                throw new HttpError(409, "This email is already being processed. Refresh the history.");
            }

            throw new HttpError(
                409,
                "Gmail's send result is unknown. Check your Gmail Sent folder before creating a new message; MarQuest will not automatically resend it."
            );
        }

        if (emailRecord.status === "failed") {
            // Only explicit provider rejection is marked failed; it is safe to try again.
            emailRecord = await EmailMessage.findOneAndUpdate(
                { _id: emailRecord._id, status: "failed" },
                {
                    $set: {
                        status: "pending",
                        failureReason: "",
                        lastAttemptAt: new Date()
                    }
                },
                { new: true }
            );

            if (!emailRecord) {
                throw new HttpError(409, "This email is already being retried. Refresh the history.");
            }
        } else {
            throw new HttpError(409, "This email cannot be retried in its current state.");
        }
    } else {
        try {
            emailRecord = await EmailMessage.create({
                workspaceId,
                creator: creator._id,
                senderUser: sender.id,
                provider: "gmail",
                idempotencyKey,
                recipientEmail: creator.email.toLowerCase(),
                replyToEmail: connection.email,
                fromAddress: connection.email,
                subject,
                messageText: message,
                status: "pending",
                lastAttemptAt: new Date()
            });
        } catch (error) {
            // A parallel submit may have created the same workspace key first.
            if (error.code !== 11000) throw error;

            const existing = await EmailMessage.findOne({ workspaceId, idempotencyKey });
            if (!existing || !payloadMatches(existing)) {
                throw new HttpError(409, "This send request key is already in use.");
            }
            if (existing.status === "sent") {
                return { message: toHistoryItem(existing), duplicate: true };
            }
            throw new HttpError(409, "This email is already being processed. Refresh the history.");
        }
    }

    let providerResult;

    try {
        providerResult = await sendWithGmail({
            connection,
            fromName: sender.name,
            to: emailRecord.recipientEmail,
            subject: emailRecord.subject,
            text: emailRecord.messageText,
            html: buildOutreachEmailHtml(emailRecord.messageText, sender.name)
        });
    } catch (error) {
        if (error.code === "GMAIL_REAUTH_REQUIRED") {
            connection.status = "reauthorization_required";
            await connection.save();
        }

        // Transport failures may happen after Gmail accepted the message.
        // Keep those records pending and never label them as a safe retry.
        emailRecord.status = error.deliveryUnknown ? "pending" : "failed";
        emailRecord.failureReason = String(error.message || "Gmail send failed.").slice(0, 500);
        await emailRecord.save();
        throw error;
    }

    emailRecord.status = "sent";
    emailRecord.providerMessageId = providerResult.id;
    emailRecord.sentAt = new Date();
    emailRecord.failureReason = "";
    await emailRecord.save();

    connection.lastUsedAt = new Date();
    await connection.save();
    await markCreatorContacted(creator._id, workspaceId);

    return {
        message: toHistoryItem({
            ...emailRecord.toObject(),
            senderUser: { _id: sender.id, name: sender.name, email: connection.email }
        }),
        duplicate: false
    };
};
