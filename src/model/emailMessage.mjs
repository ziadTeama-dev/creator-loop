import mongoose from "mongoose";

/**
 * Stores the message history independently from the creator profile.
 * A message always belongs to the same workspace as its creator and sender.
 */
const emailMessageSchema = new mongoose.Schema(
    {
        workspaceId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Workspace",
            required: true,
            index: true
        },
        creator: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "creatorSchema",
            required: true,
            index: true
        },
        senderUser: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },
        provider: {
            type: String,
            enum: ["gmail", "resend"],
            default: "gmail",
            required: true
        },
        providerMessageId: {
            type: String,
            trim: true,
            default: ""
        },
        idempotencyKey: {
            type: String,
            required: true,
            maxlength: 128
        },
        recipientEmail: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
            maxlength: 254
        },
        replyToEmail: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
            maxlength: 254
        },
        fromAddress: {
            type: String,
            required: true,
            trim: true,
            maxlength: 254
        },
        subject: {
            type: String,
            required: true,
            trim: true,
            maxlength: 180
        },
        messageText: {
            type: String,
            required: true,
            maxlength: 10000
        },
        status: {
            type: String,
            enum: ["pending", "sent", "failed"],
            default: "pending",
            required: true
        },
        failureReason: {
            type: String,
            maxlength: 500,
            default: ""
        },
        sentAt: {
            type: Date,
            default: null
        },
        lastAttemptAt: {
            type: Date,
            default: null
        }
    },
    { timestamps: true }
);

// The client-generated key makes a retry of the same compose action idempotent.
emailMessageSchema.index(
    { workspaceId: 1, idempotencyKey: 1 },
    { unique: true }
);

// Supports the creator's chronological email history without scanning a workspace.
emailMessageSchema.index({ workspaceId: 1, creator: 1, createdAt: -1 });

export const EmailMessage = mongoose.model("EmailMessage", emailMessageSchema);
