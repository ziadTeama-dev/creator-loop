import mongoose from "mongoose";
import { User } from "../model/user.mjs";
import { Workspace } from "../model/workspace.mjs";
import { AuthSession } from "../model/authSession.mjs";
import { HttpError } from "../utils/httpError.mjs";
import { assertObjectBody } from "../utils/requestValidation.mjs";
import {
    ACCESS_TOKEN_MAX_AGE_MS,
    REFRESH_TOKEN_MAX_AGE_MS,
    clearAuthCookies,
    createAccessToken,
    createRefreshToken,
    createTokenFamilyId,
    hashPassword,
    hashRefreshToken,
    setAuthCookies,
    setCsrfCookie
} from "../services/authService.mjs";

const safeUser = (user, workspaceName = "Your workspace") => ({
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    workspaceId: String(user.workspaceId),
    workspaceName
});

const getWorkspaceName = async (workspaceId) => {
    const workspace = await Workspace.findById(workspaceId).select("name").lean();
    return workspace?.name || "Your workspace";
};

/**
 * Create a refresh-token session and send the browser cookies.
 * Only the one-way token hash is persisted; the raw token is returned to the
 * browser through an HttpOnly cookie and is never stored in MongoDB.
 */
const createSession = async (user, req, res, statusCode = 200) => {
    const workspaceName = await getWorkspaceName(user.workspaceId);
    const refreshToken = createRefreshToken();
    const now = new Date();

    await AuthSession.create({
        userId: user._id,
        workspaceId: user.workspaceId,
        family: createTokenFamilyId(),
        tokenHash: hashRefreshToken(refreshToken),
        expiresAt: new Date(now.getTime() + REFRESH_TOKEN_MAX_AGE_MS),
        userAgent: String(req.get("user-agent") || "").slice(0, 500),
        ipAddress: String(req.ip || "").slice(0, 80)
    });

    setAuthCookies(res, createAccessToken(user), refreshToken);
    setCsrfCookie(res);

    return res.status(statusCode).json({
        success: true,
        message: statusCode === 201
            ? "Your MarQuest workspace is ready."
            : "Signed in successfully.",
        data: {
            user: safeUser(user, workspaceName),
            accessTokenExpiresInMs: ACCESS_TOKEN_MAX_AGE_MS
        }
    });
};

/**
 * Register a local account and create or claim its workspace.
 * The rollback below is deliberate: if workspace setup fails after the user
 * document is created, we must not leave an orphaned account behind.
 */
export const register = async (req, res) => {
    const body = req.body;
    assertObjectBody(body);

    const name = typeof body.name === "string" ? body.name.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const workspaceName = typeof body.workspaceName === "string" && body.workspaceName.trim()
        ? body.workspaceName.trim()
        : `${name}'s Workspace`;

    if (name.length < 2 || name.length > 70) {
        throw new HttpError(400, "Name must contain between 2 and 70 characters.");
    }
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new HttpError(400, "Please provide a valid email address.");
    }
    if (password.length < 10 || password.length > 128) {
        throw new HttpError(400, "Password must contain between 10 and 128 characters.");
    }
    if (workspaceName.length < 2 || workspaceName.length > 80) {
        throw new HttpError(400, "Workspace name must contain between 2 and 80 characters.");
    }

    if (await User.exists({ email })) {
        throw new HttpError(409, "An account with this email already exists.");
    }

    const workspaceId = new mongoose.Types.ObjectId();
    const user = await User.create({
        name,
        email,
        passwordHash: await hashPassword(password),
        workspaceId,
        role: "owner"
    });

    try {
        // The first registered owner may adopt prototype data. Later accounts
        // get newly-created workspaces and cannot see those legacy records.
        const legacyWorkspace = await Workspace.findOneAndUpdate(
            { isLegacy: true, owner: null },
            { $set: { owner: user._id, name: workspaceName, isLegacy: false } },
            { new: true }
        );

        if (legacyWorkspace) {
            user.workspaceId = legacyWorkspace._id;
            await user.save();
        } else {
            await Workspace.create({
                _id: workspaceId,
                name: workspaceName,
                owner: user._id
            });
        }
    } catch (error) {
        await User.deleteOne({ _id: user._id });
        throw error;
    }

    return createSession(user, req, res, 201);
};

/**
 * Passport verifies the password. This callback only turns the verified user
 * into MarQuest's stateless access JWT and rotating refresh-token cookie pair.
 */
export const login = (req, res, next) => {
    req.passportAuthenticate("local", (error, user, info) => {
        if (error) return next(error);

        if (!user) {
            return res.status(401).json({
                success: false,
                message: info?.message || "Invalid email or password."
            });
        }

        void createSession(user, req, res).catch(next);
    });
};

/**
 * Rotate the refresh token using a compare-and-set update. Only one concurrent
 * request can consume the old token; reuse revokes the entire token family.
 */
export const refreshSession = async (req, res) => {
    const rawToken = req.cookies?.mq_refresh;

    if (!rawToken) {
        clearAuthCookies(res);
        return res.status(401).json({
            success: false,
            message: "Your session has expired. Please sign in again."
        });
    }

    const existing = await AuthSession.findOne({
        tokenHash: hashRefreshToken(rawToken)
    });

    if (!existing) {
        clearAuthCookies(res);
        return res.status(401).json({
            success: false,
            message: "Your session is no longer valid. Please sign in again."
        });
    }

    const now = new Date();

    if (existing.revokedAt) {
        await AuthSession.updateMany(
            { family: existing.family, revokedAt: null },
            { $set: { revokedAt: now } }
        );
        clearAuthCookies(res);
        return res.status(401).json({
            success: false,
            message: "This session was already used. Please sign in again."
        });
    }

    if (existing.expiresAt <= now) {
        existing.revokedAt = now;
        await existing.save();
        clearAuthCookies(res);
        return res.status(401).json({
            success: false,
            message: "Your session has expired. Please sign in again."
        });
    }

    const user = await User.findOne({
        _id: existing.userId,
        isActive: true
    });

    if (!user) {
        await AuthSession.updateMany(
            { family: existing.family, revokedAt: null },
            { $set: { revokedAt: now } }
        );
        clearAuthCookies(res);
        return res.status(401).json({
            success: false,
            message: "This account is no longer active."
        });
    }

    const workspaceName = await getWorkspaceName(user.workspaceId);
    const nextRefreshToken = createRefreshToken();
    const nextSession = await AuthSession.create({
        userId: user._id,
        workspaceId: user.workspaceId,
        family: existing.family,
        tokenHash: hashRefreshToken(nextRefreshToken),
        expiresAt: new Date(now.getTime() + REFRESH_TOKEN_MAX_AGE_MS),
        userAgent: String(req.get("user-agent") || "").slice(0, 500),
        ipAddress: String(req.ip || "").slice(0, 80)
    });

    // Compare-and-set protects rotation when two tabs refresh simultaneously.
    const rotated = await AuthSession.findOneAndUpdate(
        { _id: existing._id, revokedAt: null, expiresAt: { $gt: now } },
        { $set: { revokedAt: now, replacedBy: nextSession._id, lastUsedAt: now } },
        { new: true }
    );

    if (!rotated) {
        await AuthSession.deleteOne({ _id: nextSession._id });
        await AuthSession.updateMany(
            { family: existing.family, revokedAt: null },
            { $set: { revokedAt: now } }
        );
        clearAuthCookies(res);
        return res.status(401).json({
            success: false,
            message: "The session could not be refreshed. Please sign in again."
        });
    }

    setAuthCookies(res, createAccessToken(user), nextRefreshToken);
    setCsrfCookie(res, req.cookies?.mq_csrf);

    return res.status(200).json({
        success: true,
        data: { user: safeUser(user, workspaceName) }
    });
};

/** Revoke the current refresh token and clear browser cookies. */
export const logout = async (req, res) => {
    const rawToken = req.cookies?.mq_refresh;

    if (rawToken) {
        await AuthSession.updateOne(
            { tokenHash: hashRefreshToken(rawToken), revokedAt: null },
            { $set: { revokedAt: new Date() } }
        );
    }

    clearAuthCookies(res);

    return res.status(200).json({
        success: true,
        message: "Signed out successfully."
    });
};

/** Return only public account fields and the active workspace display name. */
export const getCurrentUser = async (req, res) => {
    const workspaceName = await getWorkspaceName(req.user.workspaceId);

    return res.status(200).json({
        success: true,
        data: { user: safeUser(req.user, workspaceName) }
    });
};
