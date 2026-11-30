import mongoose from "mongoose";
import { Campaign } from "../model/campaign.mjs";
import { Outreach } from "../model/outreach.mjs";
import { creator as Creator } from "../model/creator.mjs";

const CAMPAIGN_STATUSES = ["draft", "active", "completed", "archived"];
const OUTREACH_STATUSES = ["not_contacted", "contacted", "replied"];
const CAMPAIGN_FIELDS = [
    "name", "gameName", "genre", "description", "goal", "status",
    "startDate", "endDate", "steamUrl", "demoUrl", "trailerUrl", "pressKitUrl"
];

const httpError = (statusCode, message) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
};

const validateBody = (body) => {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw httpError(400, "A valid JSON object is required.");
    }
};

const validateId = (id, label = "Campaign") => {
    if (!mongoose.isValidObjectId(id)) throw httpError(400, `The ${label.toLowerCase()} ID is invalid.`);
};

const cleanValue = (field, value) => {
    if (typeof value === "string") return value.trim();
    if ((field === "startDate" || field === "endDate") && value === "") return null;
    return value;
};

const pickFields = (body, fields) => {
    const payload = {};
    for (const field of fields) {
        if (Object.prototype.hasOwnProperty.call(body, field)) {
            payload[field] = cleanValue(field, body[field]);
        }
    }
    return payload;
};

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const ensureCampaign = async (id, workspaceId) => {
    const campaign = await Campaign.findOne({ _id: id, workspaceId });
    if (!campaign) throw httpError(404, "Campaign not found.");
    return campaign;
};

const getOutreachStats = (records) => {
    const stats = { total: records.length, notContacted: 0, contacted: 0, replied: 0, replyRate: 0 };
    for (const record of records) {
        if (record.status === "not_contacted") stats.notContacted += 1;
        if (record.status === "contacted") stats.contacted += 1;
        if (record.status === "replied") stats.replied += 1;
    }
    stats.replyRate = stats.total ? Number(((stats.replied / stats.total) * 100).toFixed(1)) : 0;
    return stats;
};

export const getCampaigns = async (req, res, next) => {
    try {
        const query = { workspaceId: req.user.workspaceId };
        const searchTerm = typeof req.query.q === "string" ? req.query.q.trim() : "";
        const status = typeof req.query.status === "string" ? req.query.status : "";
        if (searchTerm) {
            const escaped = escapeRegExp(searchTerm);
            query.$or = [
                { name: { $regex: escaped, $options: "i" } },
                { gameName: { $regex: escaped, $options: "i" } },
                { genre: { $regex: escaped, $options: "i" } }
            ];
        }
        if (status && status !== "all") {
            if (!CAMPAIGN_STATUSES.includes(status)) throw httpError(400, "The requested campaign status is invalid.");
            query.status = status;
        }

        const campaigns = await Campaign.find(query).sort({ updatedAt: -1 }).lean();
        const ids = campaigns.map((campaign) => campaign._id);
        const grouped = ids.length
            ? await Outreach.aggregate([
                { $match: { campaign: { $in: ids }, workspaceId: new mongoose.Types.ObjectId(req.user.workspaceId) } },
                {
                    $group: {
                        _id: "$campaign",
                        total: { $sum: 1 },
                        notContacted: { $sum: { $cond: [{ $eq: ["$status", "not_contacted"] }, 1, 0] } },
                        contacted: { $sum: { $cond: [{ $eq: ["$status", "contacted"] }, 1, 0] } },
                        replied: { $sum: { $cond: [{ $eq: ["$status", "replied"] }, 1, 0] } }
                    }
                }
            ])
            : [];
        const statsByCampaign = new Map(grouped.map((item) => [String(item._id), item]));
        const data = campaigns.map((campaign) => {
            const stats = statsByCampaign.get(String(campaign._id)) || {
                total: 0, notContacted: 0, contacted: 0, replied: 0
            };
            return {
                ...campaign,
                stats: {
                    total: stats.total,
                    notContacted: stats.notContacted,
                    contacted: stats.contacted,
                    replied: stats.replied,
                    replyRate: stats.total ? Number(((stats.replied / stats.total) * 100).toFixed(1)) : 0
                }
            };
        });

        res.status(200).json({ success: true, count: data.length, data });
    } catch (error) {
        next(error);
    }
};

export const getCampaignById = async (req, res, next) => {
    try {
        validateId(req.params.id);
        const campaign = await Campaign.findOne({ _id: req.params.id, workspaceId: req.user.workspaceId }).lean();
        if (!campaign) throw httpError(404, "Campaign not found.");

        const outreachRecords = await Outreach.find({ campaign: campaign._id, workspaceId: req.user.workspaceId })
            .populate({
                path: "creator",
                match: { workspaceId: req.user.workspaceId }, // Never populate a creator from another workspace.
                select: "name email instagramUrl youtubeUrl tiktokUrl"
            })
            .sort({ createdAt: -1 })
            .lean();
        const creators = outreachRecords.filter((record) => record.creator);
        res.status(200).json({
            success: true,
            data: { campaign, creators, stats: getOutreachStats(creators) }
        });
    } catch (error) {
        next(error);
    }
};

export const createCampaign = async (req, res, next) => {
    try {
        validateBody(req.body);
        const payload = pickFields(req.body, CAMPAIGN_FIELDS);
        if (!payload.name) throw httpError(400, "Campaign name is required.");
        if (!payload.gameName) throw httpError(400, "Game name is required.");
        const campaign = await Campaign.create({ ...payload, workspaceId: req.user.workspaceId });
        res.status(201).json({ success: true, message: "Campaign created successfully.", data: campaign });
    } catch (error) {
        next(error);
    }
};

export const updateCampaign = async (req, res, next) => {
    try {
        validateId(req.params.id);
        validateBody(req.body);
        const updates = pickFields(req.body, CAMPAIGN_FIELDS);
        if (!Object.keys(updates).length) throw httpError(400, "Provide at least one supported field to update.");
        if (Object.prototype.hasOwnProperty.call(updates, "name") && updates.name.length < 2) {
            throw httpError(400, "Campaign name must contain at least 2 characters.");
        }
        if (Object.prototype.hasOwnProperty.call(updates, "gameName") && updates.gameName.length < 2) {
            throw httpError(400, "Game name must contain at least 2 characters.");
        }
        if (Object.prototype.hasOwnProperty.call(updates, "status") && !CAMPAIGN_STATUSES.includes(updates.status)) {
            throw httpError(400, "The requested campaign status is invalid.");
        }

        const campaign = await Campaign.findOne({ _id: req.params.id, workspaceId: req.user.workspaceId });
        if (!campaign) throw httpError(404, "Campaign not found.");
        for (const [field, value] of Object.entries(updates)) campaign[field] = value;
        await campaign.save();
        res.status(200).json({ success: true, message: "Campaign updated successfully.", data: campaign });
    } catch (error) {
        next(error);
    }
};

export const deleteCampaign = async (req, res, next) => {
    try {
        validateId(req.params.id);
        const campaign = await Campaign.findOne({ _id: req.params.id, workspaceId: req.user.workspaceId });
        if (!campaign) throw httpError(404, "Campaign not found.");
        await Outreach.deleteMany({ campaign: campaign._id, workspaceId: req.user.workspaceId });
        await campaign.deleteOne();
        res.status(200).json({ success: true, message: "Campaign and its creator assignments were deleted." });
    } catch (error) {
        next(error);
    }
};

export const addCampaignCreators = async (req, res, next) => {
    try {
        validateId(req.params.id);
        validateBody(req.body);
        const campaign = await ensureCampaign(req.params.id, req.user.workspaceId);
        const requestedIds = Array.isArray(req.body.creatorIds)
            ? req.body.creatorIds
            : (req.body.creatorId ? [req.body.creatorId] : []);
        if (!requestedIds.length) throw httpError(400, "Select at least one existing creator.");
        if (requestedIds.length > 100) throw httpError(400, "Add no more than 100 creators at a time.");

        const uniqueIds = [...new Set(requestedIds.map(String))];
        uniqueIds.forEach((id) => validateId(id, "Creator"));
        const existingCreators = await Creator.find({ _id: { $in: uniqueIds }, workspaceId: req.user.workspaceId }).select("_id").lean();
        if (existingCreators.length !== uniqueIds.length) throw httpError(404, "One or more selected creators could not be found.");

        const result = await Outreach.bulkWrite(uniqueIds.map((creatorId) => ({
            updateOne: {
                filter: { campaign: campaign._id, creator: creatorId, workspaceId: req.user.workspaceId },
                update: { $setOnInsert: { campaign: campaign._id, creator: creatorId, workspaceId: req.user.workspaceId, status: "not_contacted", notes: "" } },
                upsert: true
            }
        })), { ordered: false });

        const records = await Outreach.find({ campaign: campaign._id, workspaceId: req.user.workspaceId })
            .populate({
                path: "creator",
                match: { workspaceId: req.user.workspaceId }, // Never populate a creator from another workspace.
                select: "name email instagramUrl youtubeUrl tiktokUrl"
            })
            .sort({ createdAt: -1 })
            .lean();
        res.status(200).json({
            success: true,
            message: `${result.upsertedCount || 0} creator(s) added. Existing assignments were kept.`,
            data: records.filter((record) => record.creator),
            addedCount: result.upsertedCount || 0
        });
    } catch (error) {
        next(error);
    }
};

export const updateCampaignCreator = async (req, res, next) => {
    try {
        validateId(req.params.id);
        validateId(req.params.outreachId, "Outreach");
        validateBody(req.body);
        const updates = pickFields(req.body, ["status", "notes"]);
        if (!Object.keys(updates).length) throw httpError(400, "Provide a status or notes value to update.");
        if (Object.prototype.hasOwnProperty.call(updates, "status") && !OUTREACH_STATUSES.includes(updates.status)) {
            throw httpError(400, "The requested campaign outreach status is invalid.");
        }

        const record = await Outreach.findOne({ _id: req.params.outreachId, campaign: req.params.id, workspaceId: req.user.workspaceId });
        if (!record) throw httpError(404, "Creator assignment not found in this campaign.");

        if (Object.prototype.hasOwnProperty.call(updates, "notes")) record.notes = updates.notes;
        if (Object.prototype.hasOwnProperty.call(updates, "status")) {
            record.status = updates.status;
            const now = new Date();
            if (updates.status === "not_contacted") {
                record.contactedAt = null;
                record.repliedAt = null;
            } else if (updates.status === "contacted") {
                record.contactedAt = record.contactedAt || now;
                record.repliedAt = null;
            } else if (updates.status === "replied") {
                record.contactedAt = record.contactedAt || now;
                record.repliedAt = record.repliedAt || now;
            }
        }
        await record.save();
        const updated = await Outreach.findOne({ _id: record._id, workspaceId: req.user.workspaceId })
            .populate({
                path: "creator",
                match: { workspaceId: req.user.workspaceId }, // Never populate a creator from another workspace.
                select: "name email instagramUrl youtubeUrl tiktokUrl"
            })
            .lean();
        res.status(200).json({ success: true, message: "Campaign creator updated successfully.", data: updated });
    } catch (error) {
        next(error);
    }
};

export const removeCampaignCreator = async (req, res, next) => {
    try {
        validateId(req.params.id);
        validateId(req.params.outreachId, "Outreach");
        const deleted = await Outreach.findOneAndDelete({ _id: req.params.outreachId, campaign: req.params.id, workspaceId: req.user.workspaceId });
        if (!deleted) throw httpError(404, "Creator assignment not found in this campaign.");
        res.status(200).json({ success: true, message: "Creator removed from this campaign." });
    } catch (error) {
        next(error);
    }
};
