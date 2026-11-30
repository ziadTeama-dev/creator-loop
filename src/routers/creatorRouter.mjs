import { asyncHandler } from "../utils/asyncHandler.mjs";
import { Router } from "express";
import { requirePermission } from "../middleware/authorization.mjs";
import {
    addCreator,
    deleteCreator,
    getCreatorById,
    getCreatorStats,
    getCreators,
    updateCreator
} from "../controllers/creatorController.mjs";

const creatorRouter = Router();

// Keep the statistics route before /:id so "stats" is never treated as an ID.
creatorRouter.get("/stats", requirePermission("creators:read"), asyncHandler(getCreatorStats));
creatorRouter.get("/", requirePermission("creators:read"), asyncHandler(getCreators));
creatorRouter.get("/:id", requirePermission("creators:read"), asyncHandler(getCreatorById));
creatorRouter.post("/", requirePermission("creators:create"), asyncHandler(addCreator));
creatorRouter.patch("/:id", requirePermission("creators:update"), asyncHandler(updateCreator));
creatorRouter.delete("/:id", requirePermission("creators:delete"), asyncHandler(deleteCreator));

export default creatorRouter;
