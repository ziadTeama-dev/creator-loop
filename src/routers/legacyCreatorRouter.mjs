import { Router } from "express";
import { addCreator, getCreators } from "../controllers/mediaController.mjs";
import { requirePermission } from "../middleware/authorization.mjs";

const legacyCreatorRouter = Router();

// Retain the original endpoints for older clients while sharing the same
// authentication, permission, and creator controller behavior as the new API.
legacyCreatorRouter.get("/", requirePermission("creators:read"), getCreators);
legacyCreatorRouter.post("/Create", requirePermission("creators:create"), addCreator);

export default legacyCreatorRouter;
