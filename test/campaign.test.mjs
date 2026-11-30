import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { Campaign } from "../src/model/campaign.mjs";
import { Outreach } from "../src/model/outreach.mjs";

test("campaign schema requires a campaign name and game name", async () => {
    const campaign = new Campaign({});
    await assert.rejects(campaign.validate(), (error) => {
        assert.equal(error.name, "ValidationError");
        assert.ok(error.errors.name);
        assert.ok(error.errors.gameName);
        return true;
    });
});

test("campaign schema applies defaults and timestamps", () => {
    const campaign = new Campaign({ name: "Demo Launch", gameName: "Creepy Road" });
    assert.equal(campaign.status, "draft");
    assert.equal(campaign.genre, "");
    assert.equal(campaign.description, "");
    assert.equal(campaign.goal, "");
    assert.equal(campaign.steamUrl, "");
    assert.ok(campaign.schema.options.timestamps);
});

test("campaign schema rejects unsupported status and non-http URLs", async () => {
    const campaign = new Campaign({
        name: "Demo Launch",
        gameName: "Creepy Road",
        status: "scheduled",
        steamUrl: "javascript:alert(1)"
    });
    await assert.rejects(campaign.validate(), (error) => {
        assert.ok(error.errors.status);
        assert.ok(error.errors.steamUrl);
        return true;
    });
});

test("campaign schema rejects an end date before its start date", async () => {
    const campaign = new Campaign({
        name: "Demo Launch",
        gameName: "Creepy Road",
        startDate: new Date("2026-12-10T00:00:00.000Z"),
        endDate: new Date("2026-12-09T00:00:00.000Z")
    });
    await assert.rejects(campaign.validate(), (error) => {
        assert.equal(error.name, "ValidationError");
        assert.ok(error.errors.endDate);
        return true;
    });
});

test("outreach schema defaults to an independent campaign status", () => {
    const outreach = new Outreach({
        campaign: new mongoose.Types.ObjectId(),
        creator: new mongoose.Types.ObjectId()
    });
    assert.equal(outreach.status, "not_contacted");
    assert.equal(outreach.notes, "");
    assert.equal(outreach.contactedAt, null);
    assert.equal(outreach.repliedAt, null);
    assert.ok(outreach.schema.options.timestamps);
});

test("outreach schema enforces unique campaign and creator assignments", () => {
    const uniqueIndex = Outreach.schema.indexes().find(([fields, options]) =>
        fields.campaign === 1 && fields.creator === 1 && options.unique === true
    );
    assert.ok(uniqueIndex, "Expected a unique compound index on campaign and creator.");
});
