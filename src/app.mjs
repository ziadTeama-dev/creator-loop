import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cookieParser from "cookie-parser";
import passport from "./config/passport.mjs";
import { securityHeaders } from "./config/security.mjs";
import apiRouter from "./routers/index.mjs";
import legacyCreatorRouter from "./routers/legacyCreatorRouter.mjs";
import { notFound } from "./middleware/notFound.mjs";
import { errorHandler } from "./middleware/errorHandler.mjs";
import { authenticateAccessToken, csrfProtection, verifyRequestOrigin } from "./middleware/auth.mjs";

const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const publicDirectory = path.resolve(currentDirectory, "../public");

/**
 * Compose the Express application without starting a listener or connecting
 * to MongoDB. This keeps HTTP setup independently testable.
 */
export const createApp = () => {
    const app = express();

    app.disable("x-powered-by");
    app.use(securityHeaders());

    // Bound payload sizes before parsing to protect API routes from oversized input.
    app.use(express.json({ limit: "20kb" }));
    app.use(express.urlencoded({
        extended: false,
        limit: "20kb",
        parameterLimit: 100
    }));
    app.use(cookieParser());
    app.use(passport.initialize());

    app.use("/api", apiRouter);

    // Keep the original endpoints working for existing clients.
    app.use(
        "/Creators",
        verifyRequestOrigin,
        authenticateAccessToken,
        csrfProtection,
        legacyCreatorRouter
    );

    // Static frontend files are served only after API routing.
    app.use(express.static(publicDirectory));

    // 404 and error handling must be last in the middleware chain.
    app.use(notFound);
    app.use(errorHandler);

    return app;
};

export const app = createApp();
