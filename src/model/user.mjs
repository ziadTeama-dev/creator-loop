import mongoose from "mongoose";

// A user belongs to one workspace; additional members can join it later.
const userSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true, minlength: 2, maxlength: 70 },
        email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254, index: true },
        // Never return a password hash in ordinary user queries or API responses.
        passwordHash: { type: String, required: true, select: false },
        workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "Workspace", required: true, index: true },
        role: { type: String, enum: ["owner", "admin", "member"], default: "owner", required: true },
        isActive: { type: Boolean, default: true, required: true }
    },
    { timestamps: true }
);

userSchema.set("toJSON", {
    transform(_document, returned) {
        delete returned.passwordHash;
        delete returned.__v;
        return returned;
    }
});

export const User = mongoose.model("User", userSchema);
