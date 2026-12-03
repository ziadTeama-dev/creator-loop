import { Router } from "express";
import { asyncHandler } from "../utils/asyncHandler.mjs";
import {
    completeGmailConnection,
    disconnectGmailConnection,
    getGmailConnection,
    startGmailConnection
} from "../controllers/gmailIntegrationController.mjs";
import {
    authenticateAccessToken,
    csrfProtection,
    verifyRequestOrigin
} from "../middleware/auth.mjs";

const gmailIntegrationRouter = Router();

// A Google callback is public, but it must pass the one-time browser-bound state check.
gmailIntegrationRouter.get("/callback", asyncHandler(completeGmailConnection));

// The connect URL creates a short-lived OAuth state before redirecting to Google.
gmailIntegrationRouter.get(
    "/connect",
    verifyRequestOrigin,
    authenticateAccessToken,
    asyncHandler(startGmailConnection)
);

gmailIntegrationRouter.get(
    "/",
    verifyRequestOrigin,
    authenticateAccessToken,
    asyncHandler(getGmailConnection)
);

gmailIntegrationRouter.delete(
    "/",
    verifyRequestOrigin,
    authenticateAccessToken,
    csrfProtection,
    asyncHandler(disconnectGmailConnection)
);

export default gmailIntegrationRouter;
