import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { Outreach } from "../src/model/outreach.mjs";
import {
    buildBucketDateMatch,
    getFollowUps,
    resolveDayBounds
} from "../src/services/followUpService.mjs";
import { assertFollowUpCanBeScheduled, normalizeFollowUpDate } from "../src/services/campaignService.mjs";
import { hasPermission } from "../src/middleware/authorization.mjs";

test("outreach follow-up date defaults to null and has a partial workspace/date index", () => {
    const outreach = new Outreach({
        campaign: new mongoose.Types.ObjectId(),
        creator: new mongoose.Types.ObjectId()
    });

    assert.equal(outreach.nextFollowUpAt, null);
    const index = Outreach.schema.indexes().find(([fields, options]) =>
        fields.workspaceId === 1 &&
        fields.nextFollowUpAt === 1 &&
        options.partialFilterExpression?.nextFollowUpAt?.$type === "date"
    );
    assert.ok(index, "Expected an index for scheduled follow-ups only.");
});

test("local day boundaries accept ISO timestamps and reject incomplete or reversed ranges", () => {
    const parsed = resolveDayBounds({
        dayStart: "2026-12-05T22:00:00.000Z",
        dayEnd: "2026-12-06T22:00:00.000Z"
    });

    assert.equal(parsed.dayStart.toISOString(), "2026-12-05T22:00:00.000Z");
    assert.equal(parsed.dayEnd.toISOString(), "2026-12-06T22:00:00.000Z");

    assert.throws(() => resolveDayBounds({ dayStart: "2026-12-05T00:00:00.000Z" }), /both dayStart and dayEnd/i);
    assert.throws(() => resolveDayBounds({
        dayStart: "2026-12-06T00:00:00.000Z",
        dayEnd: "2026-12-05T00:00:00.000Z"
    }), /later than dayStart/i);
});

test("follow-up buckets use half-open local-day ranges", () => {
    const start = new Date("2026-12-05T22:00:00.000Z");
    const end = new Date("2026-12-06T22:00:00.000Z");

    assert.deepEqual(buildBucketDateMatch("overdue", start, end), {
        nextFollowUpAt: { $lt: start }
    });
    assert.deepEqual(buildBucketDateMatch("today", start, end), {
        nextFollowUpAt: { $gte: start, $lt: end }
    });
    assert.deepEqual(buildBucketDateMatch("upcoming", start, end), {
        nextFollowUpAt: { $gte: end }
    });
    assert.equal(buildBucketDateMatch("all", start, end), null);
    assert.throws(() => buildBucketDateMatch("tomorrow", start, end), /bucket is invalid/i);
});

test("follow-ups cannot be scheduled before outreach begins", () => {
    const scheduledDate = new Date("2026-12-10T12:00:00.000Z");
    assert.throws(
        () => assertFollowUpCanBeScheduled("not_contacted", scheduledDate),
        /only be scheduled after a creator has been contacted/i
    );
    assert.doesNotThrow(() => assertFollowUpCanBeScheduled("contacted", scheduledDate));
    assert.doesNotThrow(() => assertFollowUpCanBeScheduled("replied", scheduledDate));
    assert.doesNotThrow(() => assertFollowUpCanBeScheduled("not_contacted", null));
});

test("follow-up date updates accept ISO dates and null, but reject invalid values", () => {
    assert.equal(
        normalizeFollowUpDate("2026-12-10T12:00:00.000Z").toISOString(),
        "2026-12-10T12:00:00.000Z"
    );
    assert.equal(normalizeFollowUpDate(null), null);
    assert.throws(() => normalizeFollowUpDate("not-a-date"), /date is invalid/i);
    assert.throws(() => normalizeFollowUpDate(""), /valid follow-up date/i);
});

test("follow-up read pipeline is scoped to the workspace and campaign filters", async (t) => {
    const workspaceId = new mongoose.Types.ObjectId();
    const campaignId = new mongoose.Types.ObjectId();
    let capturedPipeline;

    t.mock.method(Outreach, "aggregate", async (pipeline) => {
        capturedPipeline = pipeline;
        return [{
            stats: [{ total: 2, overdue: 1, today: 1, upcoming: 0 }],
            items: [],
            pagination: [{ total: 0 }]
        }];
    });

    const result = await getFollowUps(String(workspaceId), {
        campaignId: String(campaignId),
        bucket: "today",
        dayStart: "2026-12-05T00:00:00.000Z",
        dayEnd: "2026-12-06T00:00:00.000Z",
        page: "2",
        limit: "10"
    });

    assert.equal(String(capturedPipeline[0].$match.workspaceId), String(workspaceId));
    assert.equal(String(capturedPipeline[0].$match.campaign), String(campaignId));
    assert.deepEqual(capturedPipeline[0].$match.status, { $in: ["contacted", "replied"] });
    assert.deepEqual(capturedPipeline[0].$match.nextFollowUpAt, { $type: "date" });
    assert.equal(result.pagination.page, 2);
    assert.equal(result.pagination.limit, 10);
    assert.equal(result.stats.overdue, 1);
    assert.equal(result.stats.today, 1);

    const facetStages = capturedPipeline.filter((stage) => stage.$facet);
    assert.equal(facetStages.length, 1, "The aggregation must contain exactly one $facet stage.");

    const facet = facetStages[0].$facet;
    assert.ok(facet.items[0].$match.nextFollowUpAt.$gte instanceof Date);
    assert.ok(facet.pagination[0].$match.nextFollowUpAt.$gte instanceof Date);
    assert.ok(facet.stats.some((stage) => stage.$group), "Stats should be calculated independently of the selected bucket.");
    for (const stages of Object.values(facet)) {
        assert.equal(stages.some((stage) => stage.$facet), false, "Nested $facet stages are not supported by MongoDB.");
    }
});

test("members can read follow-ups using the campaign read permission", () => {
    assert.equal(hasPermission("member", "campaigns:read"), true);
    assert.equal(hasPermission("admin", "campaigns:read"), true);
    assert.equal(hasPermission("owner", "campaigns:read"), true);
});
