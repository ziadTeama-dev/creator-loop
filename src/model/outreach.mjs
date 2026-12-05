import mongoose from "mongoose";
import { creator } from "./creator.mjs";

const outreachSchema = new mongoose.Schema(
    {
        // Keep assignment tenant ownership explicit, even when records are queried by campaign.
        workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "Workspace", default: null, index: true },
        campaign: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Campaign",
            required: true,
            index: true
        },
        creator: {
            type: mongoose.Schema.Types.ObjectId,
            ref: creator.modelName,
            required: true
        },
        status: {
            type: String,
            enum: {
                values: ["not_contacted", "contacted", "replied"],
                message: "Campaign outreach status is invalid."
            },
            default: "not_contacted",
            required: true
        },
        notes: {
            type: String,
            trim: true,
            maxlength: [1200, "Campaign notes cannot exceed 1200 characters."],
            default: ""
        },
        contactedAt: { type: Date, default: null },
        repliedAt: { type: Date, default: null },
        // A follow-up belongs to this campaign assignment, not the global creator profile.
        nextFollowUpAt: { type: Date, default: null }
    },
    { timestamps: true }
);

outreachSchema.index({ campaign: 1, creator: 1 }, { unique: true });
// Exclude assignments without a scheduled date from the follow-up lookup index.
outreachSchema.index(
    { workspaceId: 1, nextFollowUpAt: 1 },
    { partialFilterExpression: { nextFollowUpAt: { $type: "date" } } }
);

export const Outreach = mongoose.model("Outreach", outreachSchema);
