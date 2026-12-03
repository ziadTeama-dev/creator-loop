import mongoose from "mongoose";

/**
 * Short-lived, single-use OAuth state bound to the MarQuest user and browser.
 * The raw state lives only in a protected cookie; MongoDB stores its SHA-256 hash.
 */
const gmailOAuthStateSchema = new mongoose.Schema(
    {
        stateHash: { type: String, required: true, unique: true },
        codeVerifier: { type: String, required: true, select: false },
        userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "Workspace", required: true },
        expiresAt: { type: Date, required: true }
    },
    { timestamps: true }
);

gmailOAuthStateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const GmailOAuthState = mongoose.model("GmailOAuthState", gmailOAuthStateSchema);
