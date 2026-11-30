import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { HttpError } from "../src/utils/httpError.mjs";
import {
    assertObjectBody,
    assertObjectId,
    escapeRegExp,
    pickFields
} from "../src/utils/requestValidation.mjs";
import { errorHandler } from "../src/middleware/errorHandler.mjs";

const createResponse = () => ({
    statusCode: null,
    body: null,
    status(code) {
        this.statusCode = code;
        return this;
    },
    json(body) {
        this.body = body;
        return this;
    }
});

test("request body validation accepts objects and rejects arrays or primitives", () => {
    assert.doesNotThrow(() => assertObjectBody({ name: "MarQuest" }));
    assert.throws(() => assertObjectBody([]), HttpError);
    assert.throws(() => assertObjectBody("not-an-object"), HttpError);
    assert.throws(() => assertObjectBody(null), HttpError);
});

test("Mongo identifier validation accepts ObjectIds and rejects invalid values", () => {
    assert.doesNotThrow(() => assertObjectId(new mongoose.Types.ObjectId(), "Creator"));
    assert.throws(() => assertObjectId("not-an-id", "Creator"), (error) => {
        assert.equal(error.statusCode, 400);
        assert.match(error.message, /creator ID is invalid/i);
        return true;
    });
});

test("field picking ignores unsupported client properties and applies normalization", () => {
    const payload = pickFields(
        { name: "  Ziad  ", role: "owner", passwordHash: "not-allowed" },
        ["name"],
        (_field, value) => value.trim()
    );

    assert.deepEqual(payload, { name: "Ziad" });
});

test("search values are escaped before being used in a Mongo regular expression", () => {
    assert.equal(escapeRegExp("game+launch(test)"), "game\\+launch\\(test\\)");
});

test("central error middleware preserves known HTTP errors", () => {
    const response = createResponse();

    errorHandler(new HttpError(409, "The account already exists."), {}, response, () => {});

    assert.equal(response.statusCode, 409);
    assert.deepEqual(response.body, {
        success: false,
        message: "The account already exists."
    });
});

test("central error middleware returns a specific message for duplicate email", () => {
    const response = createResponse();
    const error = new Error("duplicate key");
    error.code = 11000;
    error.keyPattern = { email: 1 };

    errorHandler(error, {}, response, () => {});

    assert.equal(response.statusCode, 409);
    assert.equal(response.body.message, "An account with this email already exists.");
});

test("central error middleware maps malformed JSON to a 400 response", () => {
    const response = createResponse();
    const error = new Error("Invalid JSON");
    error.type = "entity.parse.failed";

    errorHandler(error, {}, response, () => {});

    assert.equal(response.statusCode, 400);
    assert.equal(response.body.message, "The request body contains invalid JSON.");
});
