import mongoose from "mongoose";

const isOptionalHttpUrl = (value) => {
    if (!value) return true;
    try {
        const parsed = new URL(value);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
        return false;
    }
};

const campaignSchema = new mongoose.Schema(
    {
        // Every campaign belongs to exactly one tenant workspace.
        workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "Workspace", default: null, index: true },
        name: {
            type: String,
            required: [true, "Campaign name is required."],
            trim: true,
            minlength: [2, "Campaign name must contain at least 2 characters."],
            maxlength: [100, "Campaign name cannot exceed 100 characters."]
        },
        gameName: {
            type: String,
            required: [true, "Game name is required."],
            trim: true,
            minlength: [2, "Game name must contain at least 2 characters."],
            maxlength: [100, "Game name cannot exceed 100 characters."]
        },
        genre: { type: String, trim: true, maxlength: 80, default: "" },
        description: { type: String, trim: true, maxlength: 2000, default: "" },
        goal: { type: String, trim: true, maxlength: 300, default: "" },
        status: {
            type: String,
            enum: {
                values: ["draft", "active", "completed", "archived"],
                message: "Campaign status is invalid."
            },
            default: "draft",
            required: true
        },
        startDate: { type: Date, default: null },
        endDate: {
            type: Date,
            default: null,
            validate: {
                validator(value) {
                    return !value || !this.startDate || value >= this.startDate;
                },
                message: "Campaign end date must be on or after its start date."
            }
        },
        steamUrl: {
            type: String, trim: true, maxlength: 1000, default: "",
            validate: { validator: isOptionalHttpUrl, message: "Steam URL must use HTTP or HTTPS." }
        },
        demoUrl: {
            type: String, trim: true, maxlength: 1000, default: "",
            validate: { validator: isOptionalHttpUrl, message: "Demo URL must use HTTP or HTTPS." }
        },
        trailerUrl: {
            type: String, trim: true, maxlength: 1000, default: "",
            validate: { validator: isOptionalHttpUrl, message: "Trailer URL must use HTTP or HTTPS." }
        },
        pressKitUrl: {
            type: String, trim: true, maxlength: 1000, default: "",
            validate: { validator: isOptionalHttpUrl, message: "Press kit URL must use HTTP or HTTPS." }
        }
    },
    { timestamps: true }
);

export const Campaign = mongoose.model("Campaign", campaignSchema);
