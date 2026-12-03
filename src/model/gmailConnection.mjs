import mongoose from "mongoose";

/**
 * One user's private Gmail authorization.
 * Refresh tokens are encrypted before persistence and never selected by default.
 */
const gmailConnectionSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            unique: true
        },
        workspaceId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Workspace",
            required: true,
            index: true
        },
        email: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
            maxlength: 254
        },
        refreshTokenEncrypted: {
            type: String,
            required: true,
            select: false
        },
        scopes: {
            type: [String],
            default: []
        },
        status: {
            type: String,
            enum: ["connected", "reauthorization_required"],
            default: "connected",
            required: true
        },
        connectedAt: {
            type: Date,
            default: Date.now
        },
        lastUsedAt: {
            type: Date,
            default: null
        }
    },
    { timestamps: true }
);

gmailConnectionSchema.index({ workspaceId: 1, userId: 1 }, { unique: true });

export const GmailConnection = mongoose.model("GmailConnection", gmailConnectionSchema);
