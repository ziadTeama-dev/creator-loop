import { asyncHandler } from "../utils/asyncHandler.mjs";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { requirePermission } from "../middleware/authorization.mjs";
import {
    addCreator,
    deleteCreator,
    getCreatorById,
    getCreatorStats,
    getCreators,
    updateCreator
} from "../controllers/creatorController.mjs";
import {
    getCreatorEmails,
    sendCreatorEmailToCreator
} from "../controllers/creatorEmailController.mjs";

const creatorRouter = Router();

// Prevent a compromised account from using the application as a bulk-mail relay.
const creatorEmailLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) => String(req.user?.id || req.ip),
    message: { success: false, message: "You have reached the email sending limit. Try again later." }
});

// Keep the statistics route before /:id so "stats" is never treated as an ID.
creatorRouter.get("/stats", requirePermission("creators:read"), asyncHandler(getCreatorStats));
creatorRouter.get("/", requirePermission("creators:read"), asyncHandler(getCreators));
creatorRouter.get("/:id", requirePermission("creators:read"), asyncHandler(getCreatorById));
creatorRouter.get("/:id/emails", requirePermission("creators:read"), asyncHandler(getCreatorEmails));
creatorRouter.post("/:id/emails", creatorEmailLimiter, requirePermission("creators:email"), asyncHandler(sendCreatorEmailToCreator));
creatorRouter.post("/", requirePermission("creators:create"), asyncHandler(addCreator));
creatorRouter.patch("/:id", requirePermission("creators:update"), asyncHandler(updateCreator));
creatorRouter.delete("/:id", requirePermission("creators:delete"), asyncHandler(deleteCreator));

export default creatorRouter;
