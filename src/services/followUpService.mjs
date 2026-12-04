import mongoose from "mongoose";
import { Outreach } from "../model/outreach.mjs";
import { creator as Creator } from "../model/creator.mjs";
import { Campaign } from "../model/campaign.mjs";
import { HttpError } from "../utils/httpError.mjs";
import { assertObjectId, escapeRegExp } from "../utils/requestValidation.mjs";

const FOLLOW_UP_BUCKETS = ["overdue", "today", "upcoming", "all"];

const parseBoundary = (value, label) => {
    if (typeof value !== "string" || !value.trim()) {
        throw new HttpError(400, `${label} must be a valid ISO date.`);
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        throw new HttpError(400, `${label} must be a valid ISO date.`);
    }
    return date;
};

/**
 * Resolve the user's local calendar-day boundaries supplied by the browser.
 * Non-browser API clients fall back to UTC boundaries when neither is provided.
 */
export const resolveDayBounds = (filters = {}, now = new Date()) => {
    const hasStart = filters.dayStart !== undefined && filters.dayStart !== "";
    const hasEnd = filters.dayEnd !== undefined && filters.dayEnd !== "";

    if (hasStart !== hasEnd) {
        throw new HttpError(400, "Provide both dayStart and dayEnd, or omit both.");
    }

    if (hasStart) {
        const dayStart = parseBoundary(filters.dayStart, "dayStart");
        const dayEnd = parseBoundary(filters.dayEnd, "dayEnd");
        if (dayEnd <= dayStart) {
            throw new HttpError(400, "dayEnd must be later than dayStart.");
        }
        return { dayStart, dayEnd };
    }

    const dayStart = new Date(Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate()
    ));
    const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
    return { dayStart, dayEnd };
};

/** Build the date predicate for one of the Follow-up Center buckets. */
export const buildBucketDateMatch = (bucket, dayStart, dayEnd) => {
    if (!FOLLOW_UP_BUCKETS.includes(bucket)) {
        throw new HttpError(400, "The requested follow-up bucket is invalid.");
    }

    if (bucket === "overdue") return { nextFollowUpAt: { $lt: dayStart } };
    if (bucket === "today") {
        return { nextFollowUpAt: { $gte: dayStart, $lt: dayEnd } };
    }
    if (bucket === "upcoming") return { nextFollowUpAt: { $gte: dayEnd } };
    return null;
};

const parsePositiveInteger = (value, fallback, maximum, field) => {
    if (value === undefined || value === "") return fallback;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > maximum) {
        throw new HttpError(400, `${field} must be an integer between 1 and ${maximum}.`);
    }
    return parsed;
};

/**
 * Return follow-ups for one workspace. Creator and campaign lookups also check
 * workspace ownership, preventing dangling or cross-tenant joined documents.
 */
export const getFollowUps = async (workspaceId, filters = {}) => {
    const { dayStart, dayEnd } = resolveDayBounds(filters);
    const bucket = typeof filters.bucket === "string" && filters.bucket
        ? filters.bucket
        : "all";
    const dateMatch = buildBucketDateMatch(bucket, dayStart, dayEnd);
    const page = parsePositiveInteger(filters.page, 1, 100000, "page");
    const limit = parsePositiveInteger(filters.limit, 25, 100, "limit");
    const searchTerm = typeof filters.q === "string" ? filters.q.trim() : "";

    if (searchTerm.length > 100) {
        throw new HttpError(400, "Search text cannot exceed 100 characters.");
    }

    const workspaceObjectId = new mongoose.Types.ObjectId(workspaceId);
    const match = {
        workspaceId: workspaceObjectId,
        status: { $in: ["contacted", "replied"] },
        nextFollowUpAt: { $type: "date" }
    };

    if (filters.campaignId) {
        assertObjectId(filters.campaignId, "Campaign");
        match.campaign = new mongoose.Types.ObjectId(filters.campaignId);
    }

    const pipeline = [
        { $match: match },
        {
            $lookup: {
                from: Creator.collection.name,
                let: { creatorId: "$creator" },
                pipeline: [
                    {
                        $match: {
                            $expr: {
                                $and: [
                                    { $eq: ["$_id", "$$creatorId"] },
                                    { $eq: ["$workspaceId", workspaceObjectId] }
                                ]
                            }
                        }
                    },
                    { $project: { _id: 1, name: 1, email: 1 } }
                ],
                as: "creator"
            }
        },
        { $unwind: "$creator" },
        {
            $lookup: {
                from: Campaign.collection.name,
                let: { campaignId: "$campaign" },
                pipeline: [
                    {
                        $match: {
                            $expr: {
                                $and: [
                                    { $eq: ["$_id", "$$campaignId"] },
                                    { $eq: ["$workspaceId", workspaceObjectId] }
                                ]
                            }
                        }
                    },
                    { $project: { _id: 1, name: 1, gameName: 1 } }
                ],
                as: "campaign"
            }
        },
        { $unwind: "$campaign" }
    ];

    if (searchTerm) {
        const expression = { $regex: escapeRegExp(searchTerm), $options: "i" };
        pipeline.push({
            $match: {
                $or: [
                    { "creator.name": expression },
                    { "creator.email": expression },
                    { "campaign.name": expression },
                    { "campaign.gameName": expression }
                ]
            }
        });
    }

    const filterPipeline = dateMatch ? [{ $match: dateMatch }] : [];
    pipeline.push({
        $facet: {
            stats: [
                {
                    $group: {
                        _id: null,
                        total: { $sum: 1 },
                        overdue: {
                            $sum: { $cond: [{ $lt: ["$nextFollowUpAt", dayStart] }, 1, 0] }
                        },
                        today: {
                            $sum: {
                                $cond: [{
                                    $and: [
                                        { $gte: ["$nextFollowUpAt", dayStart] },
                                        { $lt: ["$nextFollowUpAt", dayEnd] }
                                    ]
                                }, 1, 0]
                            }
                        },
                        upcoming: {
                            $sum: { $cond: [{ $gte: ["$nextFollowUpAt", dayEnd] }, 1, 0] }
                        }
                    }
                }
            ],
            filtered: [
                ...filterPipeline,
                {
                    $facet: {
                        items: [
                            { $sort: { nextFollowUpAt: 1, _id: 1 } },
                            { $skip: (page - 1) * limit },
                            { $limit: limit },
                            {
                                $project: {
                                    _id: 1,
                                    status: 1,
                                    notes: 1,
                                    contactedAt: 1,
                                    repliedAt: 1,
                                    nextFollowUpAt: 1,
                                    creator: 1,
                                    campaign: 1
                                }
                            }
                        ],
                        pagination: [{ $count: "total" }]
                    }
                }
            ]
        }
    });

    const [aggregateResult] = await Outreach.aggregate(pipeline);
    const filtered = aggregateResult?.filtered?.[0] || {};
    const total = filtered.pagination?.[0]?.total || 0;
    const stats = aggregateResult?.stats?.[0] || {
        total: 0,
        overdue: 0,
        today: 0,
        upcoming: 0
    };

    return {
        items: filtered.items || [],
        pagination: {
            page,
            limit,
            total,
            pages: Math.ceil(total / limit)
        },
        stats: {
            total: stats.total || 0,
            overdue: stats.overdue || 0,
            today: stats.today || 0,
            upcoming: stats.upcoming || 0
        },
        bucket,
        dayStart,
        dayEnd
    };
};
