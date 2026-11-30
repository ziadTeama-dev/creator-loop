import mongoose from "mongoose";
import { creator as Creator } from "../model/creator.mjs";
import { Outreach } from "../model/outreach.mjs";

const VALID_STATUSES = ["not_contacted", "contacted", "replied"];
const EDITABLE_FIELDS = ["name", "email", "instagramUrl", "youtubeUrl", "tiktokUrl", "notes"];

const httpError = (statusCode, message) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const REGEX_META_CHARACTERS = new Set([".", "^", "$", "*", "+", "?", "(", ")", "[", "]", "{", "}", "|", "\\"]);
const escapeRegExp = (value) => Array.from(value, (character) =>
    REGEX_META_CHARACTERS.has(character) ? "\\" + character : character
).join("");

const cleanString = (value) => typeof value === "string" ? value.trim() : value;

const pickCreatorFields = (body, fields) => {
    const payload = {};
    for (const field of fields) {
        if (Object.prototype.hasOwnProperty.call(body, field)) {
            const value = cleanString(body[field]);
            payload[field] = value === "" ? undefined : value;
        }
    }
    return payload;
};

const validateBody = (body) => {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw httpError(400, "A valid JSON object is required.");
    }
};

const validateId = (id) => {
    if (!mongoose.isValidObjectId(id)) throw httpError(400, "The creator ID is invalid.");
};

export const getCreators = async (req, res, next) => {
    try {
        const query = { workspaceId: req.user.workspaceId };
        const searchTerm = typeof req.query.q === "string" ? req.query.q.trim() : "";
        const status = typeof req.query.status === "string" ? req.query.status : "";
        const sortOption = typeof req.query.sort === "string" ? req.query.sort : "newest";

        if (searchTerm) {
            const escaped = escapeRegExp(searchTerm);
            query.$or = [
                { name: { $regex: escaped, $options: "i" } },
                { email: { $regex: escaped, $options: "i" } }
            ];
        }

        if (status) {
            if (!VALID_STATUSES.includes(status)) throw httpError(400, "The requested outreach status is invalid.");
            query.status = status;
        }

        const sortMap = {
            newest: { createdAt: -1 },
            oldest: { createdAt: 1 },
            name_asc: { name: 1 },
            name_desc: { name: -1 }
        };

        const creators = await Creator.find(query).sort(sortMap[sortOption] ?? sortMap.newest).lean();
        res.status(200).json({ success: true, count: creators.length, data: creators });
    } catch (error) {
        next(error);
    }
};

export const getCreatorStats = async (req, res, next) => {
    try {
        const [total, notContacted, contacted, replied] = await Promise.all([
            Creator.countDocuments({ workspaceId: req.user.workspaceId }),
            Creator.countDocuments({ workspaceId: req.user.workspaceId, status: "not_contacted" }),
            Creator.countDocuments({ workspaceId: req.user.workspaceId, status: "contacted" }),
            Creator.countDocuments({ workspaceId: req.user.workspaceId, status: "replied" })
        ]);
        res.status(200).json({ success: true, data: { total, notContacted, contacted, replied } });
    } catch (error) {
        next(error);
    }
};

export const getCreatorById = async (req, res, next) => {
    try {
        validateId(req.params.id);
        const foundCreator = await Creator.findOne({ _id: req.params.id, workspaceId: req.user.workspaceId }).lean();
        if (!foundCreator) throw httpError(404, "Creator not found.");
        res.status(200).json({ success: true, data: foundCreator });
    } catch (error) {
        next(error);
    }
};

export const addCreator = async (req, res, next) => {
    try {
        validateBody(req.body);
        const payload = pickCreatorFields(req.body, EDITABLE_FIELDS);
        if (!payload.name) throw httpError(400, "Creator name is required.");

        const createdCreator = await Creator.create({ ...payload, workspaceId: req.user.workspaceId });
        res.status(201).json({
            success: true,
            message: "Creator created successfully.",
            data: createdCreator
        });
    } catch (error) {
        next(error);
    }
};

export const updateCreator = async (req, res, next) => {
    try {
        validateId(req.params.id);
        validateBody(req.body);

        const updates = pickCreatorFields(req.body, [...EDITABLE_FIELDS, "status"]);
        if (Object.keys(updates).length === 0) throw httpError(400, "Provide at least one supported field to update.");
        if (Object.prototype.hasOwnProperty.call(updates, "name") && !updates.name) {
            throw httpError(400, "Creator name cannot be empty.");
        }
        if (Object.prototype.hasOwnProperty.call(updates, "status") && !VALID_STATUSES.includes(updates.status)) {
            throw httpError(400, "The requested outreach status is invalid.");
        }

        const foundCreator = await Creator.findOne({ _id: req.params.id, workspaceId: req.user.workspaceId });
        if (!foundCreator) throw httpError(404, "Creator not found.");

        for (const [field, value] of Object.entries(updates)) foundCreator[field] = value;

        if (Object.prototype.hasOwnProperty.call(updates, "status")) {
            const now = new Date();
            if (updates.status === "not_contacted") {
                foundCreator.contactedAt = null;
                foundCreator.repliedAt = null;
            } else if (updates.status === "contacted") {
                foundCreator.contactedAt = foundCreator.contactedAt ?? now;
                foundCreator.repliedAt = null;
            } else if (updates.status === "replied") {
                foundCreator.contactedAt = foundCreator.contactedAt ?? now;
                foundCreator.repliedAt = foundCreator.repliedAt ?? now;
            }
        }

        await foundCreator.save();
        res.status(200).json({
            success: true,
            message: "Creator updated successfully.",
            data: foundCreator
        });
    } catch (error) {
        next(error);
    }
};

export const deleteCreator = async (req, res, next) => {
    try {
        validateId(req.params.id);
        const deletedCreator = await Creator.findOneAndDelete({ _id: req.params.id, workspaceId: req.user.workspaceId });
        if (!deletedCreator) throw httpError(404, "Creator not found.");
        // Remove campaign-specific assignments, never the campaign or any other creator.
        await Outreach.deleteMany({ creator: deletedCreator._id, workspaceId: req.user.workspaceId });
        res.status(200).json({ success: true, message: "Creator deleted successfully." });
    } catch (error) {
        next(error);
    }
};
