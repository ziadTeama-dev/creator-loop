import mongoose from "mongoose";

// Only a SHA-256 hash of a refresh token is stored. The raw token exists only
// in the user's HttpOnly cookie and is rotated whenever it is used.
const authSessionSchema = new mongoose.Schema(
    {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
        workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "Workspace", required: true, index: true },
        family: { type: String, required: true, index: true },
        tokenHash: { type: String, required: true, unique: true },
        expiresAt: { type: Date, required: true },
        revokedAt: { type: Date, default: null },
        replacedBy: { type: mongoose.Schema.Types.ObjectId, ref: "AuthSession", default: null },
        lastUsedAt: { type: Date, default: null },
        userAgent: { type: String, maxlength: 500, default: "" },
        ipAddress: { type: String, maxlength: 80, default: "" }
    },
    { timestamps: true }
);

// MongoDB removes expired sessions automatically; API checks still compare expiresAt.
authSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AuthSession = mongoose.model("AuthSession", authSessionSchema);
