import { EmailMessage } from "../model/emailMessage.mjs";
import { creator as Creator } from "../model/creator.mjs";
import { sendWithResend, isEmailProviderConfigured } from "../providers/email/resendProvider.mjs";
import { buildOutreachEmailHtml } from "../utils/emailTemplate.mjs";
import { HttpError } from "../utils/httpError.mjs";
import { assertObjectId } from "../utils/requestValidation.mjs";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const IDEMPOTENCY_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_HISTORY_ITEMS = 50;

const normalizeText = (value) => typeof value === "string" ? value.trim() : "";

const assertEmail = (value, label) => {
    if (typeof value !== "string" || value.length > 254 || !EMAIL_PATTERN.test(value)) {
        throw new HttpError(400, `A valid ${label} email address is required.`);
    }
};

/**
 * Retrieve a creator and enforce the workspace boundary before any email action.
 */
const getCreatorForEmail = async (creatorId, workspaceId) => {
    assertObjectId(creatorId, "Creator");

    const creator = await Creator.findOne({ _id: creatorId, workspaceId });
    if (!creator) throw new HttpError(404, "Creator not found.");

    assertEmail(creator.email, "creator");
    return creator;
};

const toHistoryItem = (message) => ({
    id: String(message._id),
    recipientEmail: message.recipientEmail,
    replyToEmail: message.replyToEmail,
    subject: message.subject,
    messageText: message.messageText,
    status: message.status,
    failureReason: message.failureReason,
    sentAt: message.sentAt,
    createdAt: message.createdAt,
    sender: message.senderUser
        ? { name: message.senderUser.name, email: message.senderUser.email }
        : null
});

const markCreatorContacted = async (creator) => {
    if (creator.status === "not_contacted") {
        creator.status = "contacted";
        creator.contactedAt = creator.contactedAt ?? new Date();
        await creator.save();
    }
};

/**
 * Read recent email history for one creator in the current workspace.
 * Message bodies are returned so the user can review what was sent.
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
 * Send a one-to-one email and keep its audit record.
 *
 * A client idempotency key is persisted before calling the provider. Retrying
 * the same failed request within 24 hours reuses the same provider key, which
 * prevents duplicate delivery when the first response was lost in transit.
 */
export const sendCreatorEmail = async ({
    creatorId,
    workspaceId,
    sender,
    idempotencyKey,
    subject: rawSubject,
    message: rawMessage
}) => {
    if (!isEmailProviderConfigured()) {
        throw new HttpError(
            503,
            "Email sending is not configured yet. Add RESEND_API_KEY and EMAIL_FROM to the server environment."
        );
    }

    if (
        typeof idempotencyKey !== "string" ||
        idempotencyKey.length < 8 ||
        idempotencyKey.length > 128 ||
        !/^[A-Za-z0-9._:-]+$/.test(idempotencyKey)
    ) {
        throw new HttpError(400, "A valid Idempotency-Key header is required.");
    }

    const subject = normalizeText(rawSubject);
    const message = typeof rawMessage === "string" ? rawMessage.trim() : "";

    if (!subject || subject.length > 180) {
        throw new HttpError(400, "Subject must contain between 1 and 180 characters.");
    }
    if (!message || message.length > 10000) {
        throw new HttpError(400, "Message must contain between 1 and 10000 characters.");
    }

    assertEmail(sender?.email, "account");

    const creator = await getCreatorForEmail(creatorId, workspaceId);
    const payloadMatches = (existing) =>
        existing.creator.equals(creator._id) &&
        existing.senderUser.equals(sender.id) &&
        existing.recipientEmail === creator.email.toLowerCase() &&
        existing.replyToEmail === sender.email.toLowerCase() &&
        existing.subject === subject &&
        existing.messageText === message;

    let emailRecord = await EmailMessage.findOne({ workspaceId, idempotencyKey });

    if (emailRecord) {
        if (!payloadMatches(emailRecord)) {
            throw new HttpError(409, "This send request key was already used for different email content.");
        }

        if (emailRecord.status === "sent") {
            await markCreatorContacted(creator);
            return { message: toHistoryItem(emailRecord), duplicate: true };
        }

        if (emailRecord.status === "pending") {
            throw new HttpError(409, "This email is already being processed. Refresh the history before retrying.");
        }

        if (Date.now() - emailRecord.createdAt.getTime() > IDEMPOTENCY_WINDOW_MS) {
            throw new HttpError(409, "This retry window has expired. Create a new email to send again.");
        }

        // Compare-and-set prevents two retries from sending the failed record at once.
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
        try {
            emailRecord = await EmailMessage.create({
                workspaceId,
                creator: creator._id,
                senderUser: sender.id,
                provider: "resend",
                idempotencyKey,
                recipientEmail: creator.email.toLowerCase(),
                replyToEmail: sender.email.toLowerCase(),
                fromAddress: process.env.EMAIL_FROM,
                subject,
                messageText: message,
                status: "pending",
                lastAttemptAt: new Date()
            });
        } catch (error) {
            // A parallel request may have inserted this unique key first.
            if (error.code !== 11000) throw error;
            const existing = await EmailMessage.findOne({ workspaceId, idempotencyKey });
            if (!existing || !payloadMatches(existing)) {
                throw new HttpError(409, "This send request key is already in use.");
            }
            if (existing.status === "sent") {
                await markCreatorContacted(creator);
                return { message: toHistoryItem(existing), duplicate: true };
            }
            throw new HttpError(409, "This email is already being processed.");
        }
    }

    try {
        const providerResult = await sendWithResend({
            to: emailRecord.recipientEmail,
            replyTo: emailRecord.replyToEmail,
            subject: emailRecord.subject,
            text: emailRecord.messageText,
            html: buildOutreachEmailHtml(emailRecord.messageText, sender.name),
            idempotencyKey: emailRecord.idempotencyKey
        });

        emailRecord.status = "sent";
        emailRecord.providerMessageId = providerResult.id;
        emailRecord.sentAt = new Date();
        emailRecord.failureReason = "";
        await emailRecord.save();

        // The creator-level status changes only after the provider accepts the email.
        await markCreatorContacted(creator);

        return {
            message: toHistoryItem({
                ...emailRecord.toObject(),
                senderUser: { name: sender.name, email: sender.email }
            }),
            duplicate: false
        };
    } catch (error) {
        emailRecord.status = "failed";
        emailRecord.failureReason = String(error.message || "Email delivery failed.").slice(0, 500);
        await emailRecord.save();
        throw error;
    }
};
