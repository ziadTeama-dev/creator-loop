import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { User } from "../src/model/user.mjs";
import { Workspace } from "../src/model/workspace.mjs";
import { AuthSession } from "../src/model/authSession.mjs";
import { hasPermission, ROLE_PERMISSIONS } from "../src/middleware/authorization.mjs";
import { createAccessToken, hashPassword, verifyPassword, setCsrfCookie } from "../src/services/authService.mjs";
import { authenticateAccessToken, csrfProtection } from "../src/middleware/auth.mjs";

// Use a test-only key so the unit tests never depend on a developer's local .env.
process.env.JWT_ACCESS_SECRET = "test-only-marquest-signing-secret-which-is-long-enough";

test("user schema normalizes email and keeps password hashes private", () => {
    const user = new User({
        name: "MarQuest Owner",
        email: " OWNER@EXAMPLE.COM ",
        passwordHash: "argon2-hash",
        workspaceId: new mongoose.Types.ObjectId()
    });

    assert.equal(user.email, "owner@example.com");
    assert.equal(User.schema.path("passwordHash").options.select, false);
    assert.equal(User.schema.path("email").options.unique, true);
    assert.equal(user.role, "owner");

    const publicUser = user.toJSON();
    assert.equal("passwordHash" in publicUser, false);
});

test("user schema requires a workspace and a password hash", async () => {
    const user = new User({ name: "Missing Workspace", email: "missing@example.com" });
    await assert.rejects(user.validate(), (error) => {
        assert.equal(error.name, "ValidationError");
        assert.ok(error.errors.workspaceId);
        assert.ok(error.errors.passwordHash);
        return true;
    });
});

test("workspace defaults to a normal non-legacy workspace", () => {
    const workspace = new Workspace({ name: "Indie Studio" });
    assert.equal(workspace.isLegacy, false);
    assert.equal(workspace.owner, null);
    assert.equal(workspace.name, "Indie Studio");
});

test("refresh sessions store token hashes and define an expiry index", () => {
    assert.equal(AuthSession.schema.path("tokenHash").options.unique, true);
    assert.ok(AuthSession.schema.path("expiresAt"));
    const ttlIndex = AuthSession.schema.indexes().find(([fields, options]) =>
        fields.expiresAt === 1 && options.expireAfterSeconds === 0
    );
    assert.ok(ttlIndex, "Expected MongoDB TTL cleanup for expired refresh sessions.");
});

test("roles grant only their explicitly listed permissions", () => {
    assert.equal(hasPermission("owner", "workspace:manage"), true);
    assert.equal(hasPermission("admin", "workspace:manage"), false);
    assert.equal(hasPermission("member", "creators:delete"), false);
    assert.equal(hasPermission("member", "creators:update"), true);
    assert.equal(hasPermission("unknown", "creators:read"), false);
    assert.deepEqual(ROLE_PERMISSIONS.owner.includes("campaigns:delete"), true);
});

test("passwords are Argon2id hashes and can be verified", async () => {
    const password = "correct horse battery staple";
    const hash = await hashPassword(password);
    assert.notEqual(hash, password);
    assert.match(hash, /^\$argon2id\$/);
    assert.equal(await verifyPassword(hash, password), true);
    assert.equal(await verifyPassword(hash, "incorrect password"), false);
});

test("access JWTs contain the workspace and role, with strict issuer/audience", () => {
    const user = {
        _id: new mongoose.Types.ObjectId(),
        workspaceId: new mongoose.Types.ObjectId(),
        role: "owner",
        name: "MarQuest Owner",
        email: "owner@example.com"
    };
    const token = createAccessToken(user);
    const payload = jwt.verify(token, process.env.JWT_ACCESS_SECRET, {
        algorithms: ["HS256"],
        issuer: "marquest",
        audience: "marquest-api"
    });

    assert.equal(payload.sub, String(user._id));
    assert.equal(payload.workspaceId, String(user.workspaceId));
    assert.equal(payload.role, "owner");
});

test("access middleware rejects missing tokens and accepts valid workspace claims", () => {
    const response = {
        statusCode: null,
        body: null,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; }
    };
    let calledNext = false;
    authenticateAccessToken({ cookies: {}, get: () => undefined }, response, () => { calledNext = true; });
    assert.equal(response.statusCode, 401);
    assert.equal(calledNext, false);

    const workspaceId = String(new mongoose.Types.ObjectId());
    const userId = String(new mongoose.Types.ObjectId());
    const token = jwt.sign(
        { workspaceId, role: "member", name: "Member", email: "member@example.com" },
        process.env.JWT_ACCESS_SECRET,
        { subject: userId, issuer: "marquest", audience: "marquest-api", expiresIn: "1m" }
    );
    const request = { cookies: { mq_access: token }, get: () => undefined };
    authenticateAccessToken(request, response, () => { calledNext = true; });
    assert.equal(calledNext, true);
    assert.equal(request.user.id, userId);
    assert.equal(request.user.workspaceId, workspaceId);
});

test("access middleware rejects a stale tab workspace header after the account changes", () => {
    const response = {
        statusCode: null,
        body: null,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; }
    };
    const workspaceId = String(new mongoose.Types.ObjectId());
    const otherWorkspaceId = String(new mongoose.Types.ObjectId());
    const userId = String(new mongoose.Types.ObjectId());
    const token = jwt.sign(
        { workspaceId, role: "owner" },
        process.env.JWT_ACCESS_SECRET,
        { subject: userId, issuer: "marquest", audience: "marquest-api", expiresIn: "1m" }
    );
    let calledNext = false;

    authenticateAccessToken({
        cookies: { mq_access: token },
        get: (name) => name === "x-marquest-workspace-id" ? otherWorkspaceId : undefined
    }, response, () => { calledNext = true; });

    assert.equal(response.statusCode, 409);
    assert.equal(response.body.success, false);
    assert.equal(calledNext, false);
});

test("CSRF cookie keeps its value when a refresh session is renewed", () => {
    let cookieName;
    let cookieValue;
    let cookieOptions;
    const response = {
        cookie(name, value, options) {
            cookieName = name;
            cookieValue = value;
            cookieOptions = options;
        }
    };

    const existingToken = "a".repeat(64);
    setCsrfCookie(response, existingToken);

    assert.equal(cookieName, "mq_csrf");
    assert.equal(cookieValue, existingToken);
    assert.equal(cookieOptions.maxAge, 30 * 24 * 60 * 60 * 1000);
});

test("Bearer-authenticated API clients do not need browser CSRF cookies", () => {
    const response = {
        statusCode: null,
        body: null,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; }
    };
    let calledNext = false;

    csrfProtection({
        method: "POST",
        cookies: {},
        get: (name) => name === "authorization" ? "Bearer api-client-token" : undefined
    }, response, () => { calledNext = true; });

    assert.equal(calledNext, true);
    assert.equal(response.statusCode, null);
});

test("CSRF middleware blocks mismatched tokens on state-changing requests", () => {
    const response = {
        statusCode: null,
        body: null,
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; }
    };
    let calledNext = false;
    csrfProtection({
        method: "POST",
        cookies: { mq_csrf: "cookie-token" },
        get: () => "different-token"
    }, response, () => { calledNext = true; });
    assert.equal(response.statusCode, 403);
    assert.equal(calledNext, false);

    csrfProtection({
        method: "GET",
        cookies: {},
        get: () => undefined
    }, response, () => { calledNext = true; });
    assert.equal(calledNext, true);
});
