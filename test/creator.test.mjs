import test from "node:test";
import assert from "node:assert/strict";
import { creator } from "../src/model/creator.mjs";

test("creator schema requires a name", async () => {
    const document = new creator({});
    await assert.rejects(document.validate(), (error) => {
        assert.equal(error.name, "ValidationError");
        assert.ok(error.errors.name);
        return true;
    });
});

test("creator schema defaults to not_contacted and timestamps", () => {
    const document = new creator({ name: "Indie Creator" });
    assert.equal(document.status, "not_contacted");
    assert.equal(document.email, "");
    assert.equal(document.instagramUrl, "");
    assert.equal(document.youtubeUrl, "");
    assert.equal(document.tiktokUrl, "");
    assert.equal(document.notes, "");
    assert.equal(document.contactedAt, null);
    assert.equal(document.repliedAt, null);
    assert.ok(document.schema.options.timestamps);
});

test("creator schema rejects an unsupported outreach status", async () => {
    const document = new creator({ name: "Indie Creator", status: "maybe" });
    await assert.rejects(document.validate(), (error) => {
        assert.equal(error.name, "ValidationError");
        assert.ok(error.errors.status);
        return true;
    });
});

test("creator schema validates optional email and social URLs", async () => {
    const badEmail = new creator({ name: "Indie Creator", email: "not-an-email" });
    await assert.rejects(badEmail.validate());

    const badUrl = new creator({ name: "Indie Creator", instagramUrl: "javascript:alert(1)" });
    await assert.rejects(badUrl.validate());

    const valid = new creator({
        name: "Indie Creator",
        email: "creator@example.com",
        instagramUrl: "https://instagram.com/creator"
    });
    await assert.doesNotReject(valid.validate());
});
