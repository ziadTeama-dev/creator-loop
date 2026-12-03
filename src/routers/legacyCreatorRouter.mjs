import { asyncHandler } from "../utils/asyncHandler.mjs";
import { Router } from "express";
import { addCreator, getCreators } from "../controllers/creatorController.mjs";
import { requirePermission } from "../middleware/authorization.mjs";

const legacyCreatorRouter = Router();

// Retain the original endpoints for older clients while sharing the same
// authentication, permission, and creator controller behavior as the new API.
legacyCreatorRouter.get("/", requirePermission("creators:read"), asyncHandler(getCreators));
legacyCreatorRouter.post("/Create", requirePermission("creators:create"), asyncHandler(addCreator));

export default legacyCreatorRouter;
