import "dotenv/config";
import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import passport from "./config/passport.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connection_mongo } from "./model/model.mjs";
import creatorRouter from "./routers/creatorRouter.mjs";
import campaignRouter from "./routers/campaignRouter.mjs";
import authRouter from "./routers/authRouter.mjs";
import { authenticateAccessToken, csrfProtection, verifyRequestOrigin } from "./middleware/auth.mjs";
import { requirePermission } from "./middleware/authorization.mjs";
import { addCreator, getCreators } from "./controllers/mediaController.mjs";

const app = express();
const port = Number(process.env.PORT) || 3000;
const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const publicDirectory = path.resolve(currentDirectory, "../public");

app.disable("x-powered-by");

// Add standard HTTP security headers. Keep HSTS and HTTPS upgrades disabled
// locally so the development server continues to work over http://localhost.
const isProduction = process.env.NODE_ENV === "production";
app.use(helmet({
    strictTransportSecurity: isProduction,
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            // The existing UI uses Google Fonts; no remote scripts are permitted.
            styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
            fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
            imgSrc: ["'self'", "data:", "https:"],
            scriptSrc: ["'self'"],
            objectSrc: ["'none'"],
            baseUri: ["'self'"],
            frameAncestors: ["'none'"],
            upgradeInsecureRequests: isProduction ? [] : null
        }
    }
}));

// Bound incoming payload sizes and form parameter counts to limit abuse.
app.use(express.json({ limit: "20kb" }));
app.use(express.urlencoded({ extended: false, limit: "20kb", parameterLimit: 100 }));
app.use(cookieParser());
app.use(passport.initialize());

app.get("/api/health", (_req, res) => {
    res.status(200).json({ success: true, message: "MarQuest API is running." });
});

app.use("/api/auth", authRouter);

// All product data routes require a valid access token and a valid CSRF token
// for state-changing requests. Controllers additionally scope every DB query
// to req.user.workspaceId to prevent cross-workspace access.
app.use("/api/creators", verifyRequestOrigin, authenticateAccessToken, csrfProtection, creatorRouter);
app.use("/api/campaigns", verifyRequestOrigin, authenticateAccessToken, csrfProtection, campaignRouter);

// Legacy endpoints remain available, but are protected exactly like the new API.
app.get("/Creators", verifyRequestOrigin, authenticateAccessToken, requirePermission("creators:read"), getCreators);
app.post("/Creators/Create", verifyRequestOrigin, authenticateAccessToken, csrfProtection, requirePermission("creators:create"), addCreator);

app.use(express.static(publicDirectory));

app.use((req, res) => {
    res.status(404).json({ success: false, message: "The requested resource was not found." });
});

app.use((error, _req, res, _next) => {
    if (error.type === "entity.parse.failed") {
        return res.status(400).json({ success: false, message: "The request body contains invalid JSON." });
    }
    if (error.name === "ValidationError") {
        return res.status(400).json({
            success: false,
            message: "Please check the submitted information.",
            errors: Object.values(error.errors).map((item) => item.message)
        });
    }
    if (error.name === "CastError") {
        return res.status(400).json({ success: false, message: "The supplied identifier or value is invalid." });
    }
    if (error.code === 11000) {
        return res.status(409).json({ success: false, message: "A creator with this unique value already exists." });
    }

    const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500;
    if (statusCode >= 500) console.error("Request failed:", error);

    return res.status(statusCode).json({
        success: false,
        message: statusCode >= 500 ? "Something went wrong. Please try again." : error.message
    });
});

const startServer = async () => {
    try {
        if (process.env.NODE_ENV === "production") {
            if (!process.env.JWT_ACCESS_SECRET || process.env.JWT_ACCESS_SECRET.length < 32 || /replace-with|change-me|example|your-secret/i.test(process.env.JWT_ACCESS_SECRET)) {
                throw new Error("JWT_ACCESS_SECRET must contain at least 32 characters in production.");
            }
            // Behind a TLS-terminating proxy, use the public HTTPS origin explicitly.
            if (!process.env.APP_ORIGIN || new URL(process.env.APP_ORIGIN).protocol !== "https:") {
                throw new Error("APP_ORIGIN must be set to the public HTTPS origin in production.");
            }
        }
        await connection_mongo();
        app.listen(port, () => console.log("MarQuest is running at http://localhost:" + port));
    } catch (error) {
        // Keep startup failures visible so a bad secret/origin is not misreported as a DB outage.
        console.error("MarQuest startup failed:", error.message);
        process.exitCode = 1;
    }
};

startServer();
