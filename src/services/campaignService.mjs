import mongoose from "mongoose";
import { Campaign } from "../model/campaign.mjs";
import { Outreach } from "../model/outreach.mjs";
import { creator as Creator } from "../model/creator.mjs";
import { HttpError } from "../utils/httpError.mjs";
import {
    assertObjectBody,
    assertObjectId,
    escapeRegExp,
    pickFields
} from "../utils/requestValidation.mjs";

const CAMPAIGN_STATUSES = ["draft", "active", "completed", "archived"];
const OUTREACH_STATUSES = ["not_contacted", "contacted", "replied"];
const CAMPAIGN_FIELDS = [
    "name", "gameName", "genre", "description", "goal", "status",
    "startDate", "endDate", "steamUrl", "demoUrl", "trailerUrl", "pressKitUrl"
];

const normalizeCampaignValue = (field, value) => {
    if (typeof value === "string") {
        const trimmed = value.trim();
        if ((field === "startDate" || field === "endDate") && trimmed === "") {
            return null;
        }
        return trimmed;
    }

    return value;
};

/**
 * Parse a JSON ISO date for a scheduled follow-up.
 * Null explicitly clears the pending action; invalid values are rejected.
 */
export const assertFollowUpCanBeScheduled = (status, nextFollowUpAt) => {
    if (nextFollowUpAt && !["contacted", "replied"].includes(status)) {
        throw new HttpError(400, "A follow-up can only be scheduled after a creator has been contacted.");
    }
};

export const normalizeFollowUpDate = (value) => {
    if (value === null) return null;
    if (typeof value !== "string" || !value.trim()) {
        throw new HttpError(400, "Provide a valid follow-up date or null to clear it.");
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        throw new HttpError(400, "The follow-up date is invalid.");
    }

    return date;
};

const loadCampaignOrThrow = async (id, workspaceId) => {
    const campaign = await Campaign.findOne({ _id: id, workspaceId });
    if (!campaign) throw new HttpError(404, "Campaign not found.");
    return campaign;
};

/** Aggregate campaign-specific outreach counts without loading every assignment. */
const getCampaignStats = async (campaignIds, workspaceId) => {
    if (campaignIds.length === 0) return new Map();

    const grouped = await Outreach.aggregate([
        {
            $match: {
                campaign: { $in: campaignIds },
                workspaceId: new mongoose.Types.ObjectId(workspaceId)
            }
        },
        {
            $group: {
                _id: "$campaign",
                total: { $sum: 1 },
                notContacted: {
                    $sum: { $cond: [{ $eq: ["$status", "not_contacted"] }, 1, 0] }
                },
                contacted: {
                    $sum: { $cond: [{ $eq: ["$status", "contacted"] }, 1, 0] }
                },
                replied: {
                    $sum: { $cond: [{ $eq: ["$status", "replied"] }, 1, 0] }
                }
            }
        }
    ]);

    return new Map(grouped.map((item) => [String(item._id), item]));
};

/** Keep one populate definition so creator data is always tenant-scoped. */
const findCampaignOutreach = (campaignId, workspaceId) =>
    Outreach.find({ campaign: campaignId, workspaceId })
        .populate({
            path: "creator",
            match: { workspaceId },
            select: "name email instagramUrl youtubeUrl tiktokUrl"
        })
        .sort({ createdAt: -1 })
        .lean();

/** Calculate totals from campaign assignments; status belongs to the assignment, not the creator. */
const summarizeOutreach = (records) => {
    const stats = {
        total: records.length,
        notContacted: 0,
        contacted: 0,
        replied: 0,
        replyRate: 0
    };

    for (const record of records) {
        if (record.status === "not_contacted") stats.notContacted += 1;
        if (record.status === "contacted") stats.contacted += 1;
        if (record.status === "replied") stats.replied += 1;
    }

    stats.replyRate = stats.total
        ? Number(((stats.replied / stats.total) * 100).toFixed(1))
        : 0;

    return stats;
};

/** List campaigns and attach their aggregated, workspace-scoped outreach statistics. */
export const listCampaigns = async (workspaceId, filters = {}) => {
    const query = { workspaceId };
    const searchTerm = typeof filters.q === "string" ? filters.q.trim() : "";
    const status = typeof filters.status === "string" ? filters.status : "";

    if (searchTerm) {
        const escaped = escapeRegExp(searchTerm);
        query.$or = [
            { name: { $regex: escaped, $options: "i" } },
            { gameName: { $regex: escaped, $options: "i" } },
            { genre: { $regex: escaped, $options: "i" } }
        ];
    }

    if (status && status !== "all") {
        if (!CAMPAIGN_STATUSES.includes(status)) {
            throw new HttpError(400, "The requested campaign status is invalid.");
        }
        query.status = status;
    }

    const campaigns = await Campaign.find(query).sort({ updatedAt: -1 }).lean();
    const statsByCampaign = await getCampaignStats(
        campaigns.map((campaign) => campaign._id),
        workspaceId
    );

    return campaigns.map((campaign) => {
        const stats = statsByCampaign.get(String(campaign._id)) || {
            total: 0,
            notContacted: 0,
            contacted: 0,
            replied: 0
        };

        return {
            ...campaign,
            stats: {
                total: stats.total,
                notContacted: stats.notContacted,
                contacted: stats.contacted,
                replied: stats.replied,
                replyRate: stats.total
                    ? Number(((stats.replied / stats.total) * 100).toFixed(1))
                    : 0
            }
        };
    });
};

/** Load one campaign with its creator assignments and campaign-specific statuses. */
export const getCampaign = async (id, workspaceId) => {
    assertObjectId(id, "Campaign");

    const campaign = await Campaign.findOne({
        _id: id,
        workspaceId
    }).lean();

    if (!campaign) throw new HttpError(404, "Campaign not found.");

    const outreachRecords = await findCampaignOutreach(campaign._id, workspaceId);
    const creators = outreachRecords.filter((record) => record.creator);

    return {
        campaign,
        creators,
        stats: summarizeOutreach(creators)
    };
};

/** Create a campaign using only the fields supported by the current API. */
export const createCampaign = async (body, workspaceId) => {
    assertObjectBody(body);

    const payload = pickFields(body, CAMPAIGN_FIELDS, normalizeCampaignValue);
    if (!payload.name) throw new HttpError(400, "Campaign name is required.");
    if (!payload.gameName) throw new HttpError(400, "Game name is required.");

    return Campaign.create({ ...payload, workspaceId });
};

/** Update a campaign after validating mutable fields and status values. */
export const updateCampaign = async (id, body, workspaceId) => {
    assertObjectId(id, "Campaign");
    assertObjectBody(body);

    const updates = pickFields(body, CAMPAIGN_FIELDS, normalizeCampaignValue);
    if (Object.keys(updates).length === 0) {
        throw new HttpError(400, "Provide at least one supported field to update.");
    }
    if (Object.prototype.hasOwnProperty.call(updates, "name") && updates.name.length < 2) {
        throw new HttpError(400, "Campaign name must contain at least 2 characters.");
    }
    if (
        Object.prototype.hasOwnProperty.call(updates, "gameName") &&
        updates.gameName.length < 2
    ) {
        throw new HttpError(400, "Game name must contain at least 2 characters.");
    }
    if (
        Object.prototype.hasOwnProperty.call(updates, "status") &&
        !CAMPAIGN_STATUSES.includes(updates.status)
    ) {
        throw new HttpError(400, "The requested campaign status is invalid.");
    }

    const campaign = await loadCampaignOrThrow(id, workspaceId);
    for (const [field, value] of Object.entries(updates)) {
        campaign[field] = value;
    }

    await campaign.save();
    return campaign;
};

/** Delete campaign assignments first; creator profiles remain in the workspace. */
export const deleteCampaign = async (id, workspaceId) => {
    assertObjectId(id, "Campaign");

    const campaign = await loadCampaignOrThrow(id, workspaceId);
    await Outreach.deleteMany({ campaign: campaign._id, workspaceId });
    await campaign.deleteOne();
};

/**
 * Assign existing workspace creators to a campaign.
 * Bulk upserts make repeat submissions idempotent and preserve existing notes/statuses.
 */
export const addCampaignCreators = async (campaignId, body, workspaceId) => {
    assertObjectId(campaignId, "Campaign");
    assertObjectBody(body);

    const campaign = await loadCampaignOrThrow(campaignId, workspaceId);
    const requestedIds = Array.isArray(body.creatorIds)
        ? body.creatorIds
        : (body.creatorId ? [body.creatorId] : []);

    if (!requestedIds.length) {
        throw new HttpError(400, "Select at least one existing creator.");
    }
    if (requestedIds.length > 100) {
        throw new HttpError(400, "Add no more than 100 creators at a time.");
    }

    const uniqueIds = [...new Set(requestedIds.map(String))];
    uniqueIds.forEach((id) => assertObjectId(id, "Creator"));

    const existingCreators = await Creator.find({
        _id: { $in: uniqueIds },
        workspaceId
    }).select("_id").lean();

    if (existingCreators.length !== uniqueIds.length) {
        throw new HttpError(404, "One or more selected creators could not be found.");
    }

    const result = await Outreach.bulkWrite(
        uniqueIds.map((creatorId) => ({
            updateOne: {
                filter: {
                    campaign: campaign._id,
                    creator: creatorId,
                    workspaceId
                },
                update: {
                    $setOnInsert: {
                        campaign: campaign._id,
                        creator: creatorId,
                        workspaceId,
                        status: "not_contacted",
                        notes: ""
                    }
                },
                upsert: true
            }
        })),
        { ordered: false }
    );

    const records = await findCampaignOutreach(campaign._id, workspaceId);

    return {
        records: records.filter((record) => record.creator),
        addedCount: result.upsertedCount || 0
    };
};

/**
 * Update campaign-only outreach data. Creator profile status is intentionally untouched.
 * Timestamp behavior mirrors creator outreach while remaining isolated per campaign.
 */
export const updateCampaignCreator = async (
    campaignId,
    outreachId,
    body,
    workspaceId
) => {
    assertObjectId(campaignId, "Campaign");
    assertObjectId(outreachId, "Outreach");
    assertObjectBody(body);

    const updates = pickFields(
        body,
        ["status", "notes", "nextFollowUpAt"],
        (field, value) => field === "nextFollowUpAt"
            ? normalizeFollowUpDate(value)
            : normalizeCampaignValue(field, value)
    );
    if (Object.keys(updates).length === 0) {
        throw new HttpError(400, "Provide a status, notes, or follow-up date to update.");
    }
    if (
        Object.prototype.hasOwnProperty.call(updates, "status") &&
        !OUTREACH_STATUSES.includes(updates.status)
    ) {
        throw new HttpError(400, "The requested campaign outreach status is invalid.");
    }

    const record = await Outreach.findOne({
        _id: outreachId,
        campaign: campaignId,
        workspaceId
    });

    if (!record) {
        throw new HttpError(404, "Creator assignment not found in this campaign.");
    }

    const resultingStatus = updates.status || record.status;
    if (Object.prototype.hasOwnProperty.call(updates, "nextFollowUpAt")) {
        assertFollowUpCanBeScheduled(resultingStatus, updates.nextFollowUpAt);
    }

    if (Object.prototype.hasOwnProperty.call(updates, "notes")) {
        record.notes = updates.notes;
    }
    if (Object.prototype.hasOwnProperty.call(updates, "nextFollowUpAt")) {
        record.nextFollowUpAt = updates.nextFollowUpAt;
    }

    if (Object.prototype.hasOwnProperty.call(updates, "status")) {
        record.status = updates.status;
        const now = new Date();

        if (updates.status === "not_contacted") {
            record.contactedAt = null;
            record.repliedAt = null;
            // An untouched assignment cannot keep a pending follow-up.
            record.nextFollowUpAt = null;
        } else if (updates.status === "contacted") {
            record.contactedAt = record.contactedAt || now;
            record.repliedAt = null;
        } else if (updates.status === "replied") {
            record.contactedAt = record.contactedAt || now;
            record.repliedAt = record.repliedAt || now;
        }
    }

    await record.save();

    return Outreach.findOne({
        _id: record._id,
        workspaceId
    })
        .populate({
            path: "creator",
            match: { workspaceId },
            select: "name email instagramUrl youtubeUrl tiktokUrl"
        })
        .lean();
};

/** Remove one assignment only; do not delete the creator or campaign itself. */
export const removeCampaignCreator = async (campaignId, outreachId, workspaceId) => {
    assertObjectId(campaignId, "Campaign");
    assertObjectId(outreachId, "Outreach");

    const deleted = await Outreach.findOneAndDelete({
        _id: outreachId,
        campaign: campaignId,
        workspaceId
    });

    if (!deleted) {
        throw new HttpError(404, "Creator assignment not found in this campaign.");
    }
};
