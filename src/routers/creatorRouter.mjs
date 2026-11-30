import { Router } from "express";
import { requirePermission } from "../middleware/authorization.mjs";
import {
    addCreator,
    deleteCreator,
    getCreatorById,
    getCreatorStats,
    getCreators,
    updateCreator
} from "../controllers/mediaController.mjs";

const creatorRouter = Router();

// Keep the statistics route before /:id so "stats" is never treated as an ID.
creatorRouter.get("/stats", requirePermission("creators:read"), getCreatorStats);
creatorRouter.get("/", requirePermission("creators:read"), getCreators);
creatorRouter.get("/:id", requirePermission("creators:read"), getCreatorById);
creatorRouter.post("/", requirePermission("creators:create"), addCreator);
creatorRouter.patch("/:id", requirePermission("creators:update"), updateCreator);
creatorRouter.delete("/:id", requirePermission("creators:delete"), deleteCreator);

export default creatorRouter;
