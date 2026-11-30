import mongoose from "mongoose";

// Workspace is the tenant boundary: every creator, campaign and outreach
// record is scoped to one workspace, not merely to whoever made the request.
const workspaceSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
            minlength: 2,
            maxlength: 80
        },
        owner: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null
        },
        // Temporary flag used only to let the first account adopt old prototype data.
        isLegacy: { type: Boolean, default: false }
    },
    { timestamps: true }
);

export const Workspace = mongoose.model("Workspace", workspaceSchema);
