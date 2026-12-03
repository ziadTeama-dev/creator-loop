import { creator as Creator } from "../model/creator.mjs";
import { Outreach } from "../model/outreach.mjs";
import { EmailMessage } from "../model/emailMessage.mjs";
import { HttpError } from "../utils/httpError.mjs";
import {
    assertObjectBody,
    assertObjectId,
    escapeRegExp,
    pickFields
} from "../utils/requestValidation.mjs";

const VALID_STATUSES = ["not_contacted", "contacted", "replied"];
const EDITABLE_FIELDS = ["name", "email", "instagramUrl", "youtubeUrl", "tiktokUrl", "notes"];
const SORT_OPTIONS = {
    newest: { createdAt: -1 },
    oldest: { createdAt: 1 },
    name_asc: { name: 1 },
    name_desc: { name: -1 }
};

const normalizeCreatorValue = (_field, value) => {
    if (typeof value !== "string") return value;
    const trimmed = value.trim();
    return trimmed === "" ? undefined : trimmed;
};

/**
 * List creators inside one workspace, with optional literal search, status and sort.
 * The workspace filter is mandatory and comes from the verified access token.
 */
export const listCreators = async (workspaceId, filters = {}) => {
    const query = { workspaceId };
    const searchTerm = typeof filters.q === "string" ? filters.q.trim() : "";
    const status = typeof filters.status === "string" ? filters.status : "";
    const sortOption = typeof filters.sort === "string" ? filters.sort : "newest";

    if (searchTerm) {
        const escaped = escapeRegExp(searchTerm);
        query.$or = [
            { name: { $regex: escaped, $options: "i" } },
            { email: { $regex: escaped, $options: "i" } }
        ];
    }

    if (status) {
        if (!VALID_STATUSES.includes(status)) {
            throw new HttpError(400, "The requested outreach status is invalid.");
        }
        query.status = status;
    }

    return Creator.find(query).sort(SORT_OPTIONS[sortOption] || SORT_OPTIONS.newest).lean();
};

/** Calculate dashboard counts for one workspace without loading creator documents. */
export const getCreatorStats = async (workspaceId) => {
    const [total, notContacted, contacted, replied] = await Promise.all([
        Creator.countDocuments({ workspaceId }),
        Creator.countDocuments({ workspaceId, status: "not_contacted" }),
        Creator.countDocuments({ workspaceId, status: "contacted" }),
        Creator.countDocuments({ workspaceId, status: "replied" })
    ]);

    return { total, notContacted, contacted, replied };
};

/** Find one creator only when it belongs to the caller's workspace. */
export const getCreator = async (id, workspaceId) => {
    assertObjectId(id, "Creator");

    const creator = await Creator.findOne({ _id: id, workspaceId }).lean();
    if (!creator) throw new HttpError(404, "Creator not found.");

    return creator;
};

/** Create a creator after validating the object body and its allow-listed fields. */
export const createCreator = async (body, workspaceId) => {
    assertObjectBody(body);

    const payload = pickFields(body, EDITABLE_FIELDS, normalizeCreatorValue);
    if (!payload.name) throw new HttpError(400, "Creator name is required.");

    return Creator.create({ ...payload, workspaceId });
};

/**
 * Update a creator and maintain the contacted/replied timestamps as its status changes.
 * Resetting to "not contacted" clears both timestamps; later statuses preserve their first time.
 */
export const updateCreator = async (id, body, workspaceId) => {
    assertObjectId(id, "Creator");
    assertObjectBody(body);

    const updates = pickFields(
        body,
        [...EDITABLE_FIELDS, "status"],
        normalizeCreatorValue
    );

    if (Object.keys(updates).length === 0) {
        throw new HttpError(400, "Provide at least one supported field to update.");
    }
    if (Object.prototype.hasOwnProperty.call(updates, "name") && !updates.name) {
        throw new HttpError(400, "Creator name cannot be empty.");
    }
    if (
        Object.prototype.hasOwnProperty.call(updates, "status") &&
        !VALID_STATUSES.includes(updates.status)
    ) {
        throw new HttpError(400, "The requested outreach status is invalid.");
    }

    const creator = await Creator.findOne({ _id: id, workspaceId });
    if (!creator) throw new HttpError(404, "Creator not found.");

    for (const [field, value] of Object.entries(updates)) {
        creator[field] = value;
    }

    if (Object.prototype.hasOwnProperty.call(updates, "status")) {
        const now = new Date();

        if (updates.status === "not_contacted") {
            creator.contactedAt = null;
            creator.repliedAt = null;
        } else if (updates.status === "contacted") {
            creator.contactedAt = creator.contactedAt ?? now;
            creator.repliedAt = null;
        } else if (updates.status === "replied") {
            creator.contactedAt = creator.contactedAt ?? now;
            creator.repliedAt = creator.repliedAt ?? now;
        }
    }

    await creator.save();
    return creator;
};

/**
 * Delete a creator and its campaign-specific outreach records.
 * Campaigns and other creators are intentionally left untouched.
 */
export const deleteCreator = async (id, workspaceId) => {
    assertObjectId(id, "Creator");

    const deletedCreator = await Creator.findOneAndDelete({ _id: id, workspaceId });
    if (!deletedCreator) throw new HttpError(404, "Creator not found.");

    await Promise.all([
        Outreach.deleteMany({
            creator: deletedCreator._id,
            workspaceId
        }),
        // Email history stores recipient details and message content. Remove it
        // with the creator instead of leaving personal data orphaned in a workspace.
        EmailMessage.deleteMany({
            creator: deletedCreator._id,
            workspaceId
        })
    ]);

    return deletedCreator;
};
