import { timingSafeEqual } from "node:crypto";
import jwt from "jsonwebtoken";

// Development has a local-only fallback so a new clone can start quickly.
// Production must always provide a strong secret through environment config.
export const getAccessTokenSecret = () => {
    const configuredSecret = process.env.JWT_ACCESS_SECRET;
    if (configuredSecret && configuredSecret.length >= 32 && !/replace-with|change-me|example|your-secret/i.test(configuredSecret)) return configuredSecret;

    if (process.env.NODE_ENV === "production") {
        throw new Error("JWT_ACCESS_SECRET must contain at least 32 characters in production.");
    }

    return "marquest-local-development-secret-change-before-deployment";
};

export const authenticateAccessToken = (req, res, next) => {
    const authorization = req.get("authorization") || "";
    const bearerToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : null;
    // Explicit Authorization headers support API clients; browser requests use the HttpOnly cookie.
    const token = bearerToken || req.cookies?.mq_access;

    if (!token) {
        return res.status(401).json({ success: false, message: "Please sign in to continue." });
    }

    try {
        // JWT verification is stateless: API instances can validate the same token
        // using the same secret without keeping an in-memory login session.
        const payload = jwt.verify(token, getAccessTokenSecret(), {
            algorithms: ["HS256"],
            issuer: "marquest",
            audience: "marquest-api"
        });

        if (!payload.sub || !payload.workspaceId || !payload.role) {
            return res.status(401).json({ success: false, message: "Your session is invalid. Please sign in again." });
        }

        // Prevent a stale tab from sending an old workspace's UI action with
        // a different account's shared browser cookie after another tab signs in.
        const expectedWorkspaceId = req.get("x-marquest-workspace-id");
        if (expectedWorkspaceId && expectedWorkspaceId !== String(payload.workspaceId)) {
            return res.status(409).json({
                success: false,
                message: "Your active account changed in another tab. Reload your workspace and try again."
            });
        }

        req.user = {
            id: payload.sub,
            _id: payload.sub,
            workspaceId: payload.workspaceId,
            role: payload.role,
            name: payload.name || "",
            email: payload.email || ""
        };
        return next();
    } catch {
        return res.status(401).json({ success: false, message: "Your session has expired. Please sign in again." });
    }
};

const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);
const tokensMatch = (cookieToken, headerToken) => {
    if (typeof cookieToken !== "string" || typeof headerToken !== "string") return false;
    const left = Buffer.from(cookieToken);
    const right = Buffer.from(headerToken);
    return left.length === right.length && timingSafeEqual(left, right);
};

// SameSite cookies help, and this double-submit token adds protection to every
// state-changing request authenticated by cookies.
export const csrfProtection = (req, res, next) => {
    if (safeMethods.has(req.method)) return next();

    const authorization = req.get("authorization") || "";
    // A request authenticated only by a Bearer header does not rely on ambient
    // browser cookies, so the browser double-submit CSRF check does not apply.
    if (authorization.startsWith("Bearer ") && !req.cookies?.mq_access) return next();

    const cookieToken = req.cookies?.mq_csrf;
    const headerToken = req.get("x-csrf-token");
    if (!tokensMatch(cookieToken, headerToken)) {
        return res.status(403).json({ success: false, message: "The security token is missing or invalid. Refresh the page and try again." });
    }

    return next();
};

// Browser requests must originate from this app. Non-browser clients without an
// Origin header can still use the API with a Bearer token and their own controls.
export const verifyRequestOrigin = (req, res, next) => {
    const origin = req.get("origin");
    if (!origin) return next();

    try {
        const expectedOrigin = process.env.APP_ORIGIN || `${req.protocol}://${req.get("host")}`;
        if (new URL(origin).origin !== new URL(expectedOrigin).origin) {
            return res.status(403).json({ success: false, message: "Requests from this origin are not allowed." });
        }
        return next();
    } catch {
        return res.status(403).json({ success: false, message: "The request origin could not be validated." });
    }
};
