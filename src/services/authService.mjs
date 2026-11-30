import { createHash, randomBytes, randomUUID } from "node:crypto";
import argon2 from "argon2";
import jwt from "jsonwebtoken";
import { getAccessTokenSecret } from "../middleware/auth.mjs";

export const ACCESS_TOKEN_MAX_AGE_MS = 15 * 60 * 1000;
export const REFRESH_TOKEN_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const REFRESH_TOKEN_TTL_DAYS = 30;

const cookieSecure = process.env.NODE_ENV === "production" || process.env.COOKIE_SECURE === "true";

export const accessCookieOptions = {
    httpOnly: true,
    secure: cookieSecure,
    sameSite: "strict",
    path: "/",
    maxAge: ACCESS_TOKEN_MAX_AGE_MS
};

export const refreshCookieOptions = {
    httpOnly: true,
    secure: cookieSecure,
    sameSite: "strict",
    path: "/api/auth",
    maxAge: REFRESH_TOKEN_MAX_AGE_MS
};

export const csrfCookieOptions = {
    httpOnly: false,
    secure: cookieSecure,
    sameSite: "strict",
    path: "/",
    maxAge: REFRESH_TOKEN_MAX_AGE_MS
};

export const hashPassword = (password) => argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1
});

export const verifyPassword = (passwordHash, password) => argon2.verify(passwordHash, password);

export const createAccessToken = (user) => jwt.sign(
    {
        workspaceId: String(user.workspaceId),
        role: user.role,
        name: user.name,
        email: user.email
    },
    getAccessTokenSecret(),
    {
        algorithm: "HS256",
        subject: String(user._id),
        jwtid: randomUUID(),
        issuer: "marquest",
        audience: "marquest-api",
        expiresIn: "15m"
    }
);

export const createRefreshToken = () => randomBytes(48).toString("base64url");

export const hashRefreshToken = (token) =>
    createHash("sha256").update(token).digest("hex");

export const createTokenFamilyId = () => randomUUID();

export const setAuthCookies = (res, accessToken, refreshToken) => {
    res.cookie("mq_access", accessToken, accessCookieOptions);
    res.cookie("mq_refresh", refreshToken, refreshCookieOptions);
};

export const setCsrfCookie = (res, existingToken = null) => {
    // Keep the token value stable while extending its lifetime. In-flight
    // requests may already hold this value in their x-csrf-token header.
    const csrfToken = typeof existingToken === "string" && /^[a-f0-9]{64}$/i.test(existingToken)
        ? existingToken
        : randomBytes(32).toString("hex");
    res.cookie("mq_csrf", csrfToken, csrfCookieOptions);
};

export const clearAuthCookies = (res) => {
    res.clearCookie("mq_access", { ...accessCookieOptions, maxAge: undefined });
    res.clearCookie("mq_refresh", { ...refreshCookieOptions, maxAge: undefined });
    res.clearCookie("mq_csrf", { ...csrfCookieOptions, maxAge: undefined });
};
