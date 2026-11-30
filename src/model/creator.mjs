import mongoose from "mongoose";

const isOptionalHttpUrl = (value) => {
    if (!value) return true;

    try {
        const parsedUrl = new URL(value);
        return parsedUrl.protocol === "http:" || parsedUrl.protocol === "https:";
    } catch {
        return false;
    }
};

const creatorSchema = new mongoose.Schema(
    {
        // Records are isolated by workspace; null is only a temporary legacy default.
        workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "Workspace", default: null, index: true },
        name: {
            type: String,
            required: [true, "Creator name is required."],
            trim: true,
            minlength: [2, "Creator name must contain at least 2 characters."],
            maxlength: [70, "Creator name cannot exceed 70 characters."]
        },
        email: {
            type: String,
            trim: true,
            lowercase: true,
            maxlength: [254, "Email cannot exceed 254 characters."],
            validate: {
                validator: (value) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
                message: "Please provide a valid email address."
            },
            default: ""
        },
        instagramUrl: {
            type: String,
            trim: true,
            maxlength: [500, "Instagram URL is too long."],
            validate: {
                validator: isOptionalHttpUrl,
                message: "Instagram link must be a valid HTTP or HTTPS URL."
            },
            default: ""
        },
        youtubeUrl: {
            type: String,
            trim: true,
            maxlength: [500, "YouTube URL is too long."],
            validate: {
                validator: isOptionalHttpUrl,
                message: "YouTube link must be a valid HTTP or HTTPS URL."
            },
            default: ""
        },
        tiktokUrl: {
            type: String,
            trim: true,
            maxlength: [500, "TikTok URL is too long."],
            validate: {
                validator: isOptionalHttpUrl,
                message: "TikTok link must be a valid HTTP or HTTPS URL."
            },
            default: ""
        },
        notes: {
            type: String,
            trim: true,
            maxlength: [1200, "Notes cannot exceed 1200 characters."],
            default: ""
        },
        status: {
            type: String,
            enum: {
                values: ["not_contacted", "contacted", "replied"],
                message: "Outreach status is invalid."
            },
            default: "not_contacted",
            required: true
        },
        contactedAt: {
            type: Date,
            default: null
        },
        repliedAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true
    }
);

// Keep the original model name so Mongoose continues using the prototype's
// existing collection instead of silently creating a new one.
export const creator = mongoose.model("creatorSchema", creatorSchema);
