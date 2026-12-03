import test from "node:test";
import assert from "node:assert/strict";
import { hasPermission, requirePermission, ROLE_PERMISSIONS } from "../src/middleware/authorization.mjs";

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

const runGuard = (permission, user) => {
    const req = { user };
    const res = createResponse();
    let nextCalled = false;

    requirePermission(permission)(req, res, () => {
        nextCalled = true;
    });

    return { res, nextCalled };
};

test("permission guard rejects unauthenticated requests with 401", () => {
    const { res, nextCalled } = runGuard("creators:read", undefined);

    assert.equal(res.statusCode, 401);
    assert.equal(res.body.success, false);
    assert.equal(nextCalled, false);
});

test("permission guard allows a member to read, create, and update creators", () => {
    for (const permission of ["creators:read", "creators:create", "creators:update", "creators:email"]) {
        const { res, nextCalled } = runGuard(permission, { id: "member-1", role: "member" });

        assert.equal(res.statusCode, null, permission);
        assert.equal(nextCalled, true, permission);
    }
});

test("permission guard blocks a member from deleting creators and campaigns", () => {
    for (const permission of ["creators:delete", "campaigns:delete"]) {
        const { res, nextCalled } = runGuard(permission, { id: "member-1", role: "member" });

        assert.equal(res.statusCode, 403, permission);
        assert.equal(res.body.success, false, permission);
        assert.equal(nextCalled, false, permission);
    }
});

test("admin can manage product records but cannot manage workspace membership or settings", () => {
    for (const permission of [
        "creators:delete",
        "campaigns:delete",
        "campaigns:update"
    ]) {
        const { res, nextCalled } = runGuard(permission, { id: "admin-1", role: "admin" });

        assert.equal(res.statusCode, null, permission);
        assert.equal(nextCalled, true, permission);
    }

    for (const permission of ["members:manage", "workspace:manage"]) {
        const { res, nextCalled } = runGuard(permission, { id: "admin-1", role: "admin" });

        assert.equal(res.statusCode, 403, permission);
        assert.equal(nextCalled, false, permission);
    }
});

test("owner can manage all currently defined workspace permissions", () => {
    for (const permission of ROLE_PERMISSIONS.owner) {
        const { res, nextCalled } = runGuard(permission, { id: "owner-1", role: "owner" });

        assert.equal(res.statusCode, null, permission);
        assert.equal(nextCalled, true, permission);
    }
});

test("unknown roles fail closed instead of inheriting permissions", () => {
    const { res, nextCalled } = runGuard("creators:read", { id: "unknown-1", role: "superuser" });

    assert.equal(hasPermission("superuser", "creators:read"), false);
    assert.equal(res.statusCode, 403);
    assert.equal(nextCalled, false);
});

test("admin and owner can send creator emails", () => {
    for (const role of ["admin", "owner"]) {
        const { res, nextCalled } = runGuard("creators:email", { id: role + "-1", role });
        assert.equal(res.statusCode, null, role);
        assert.equal(nextCalled, true, role);
    }
});
