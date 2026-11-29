import { Router } from "express";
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
creatorRouter.get("/stats", getCreatorStats);
creatorRouter.get("/", getCreators);
creatorRouter.get("/:id", getCreatorById);
creatorRouter.post("/", addCreator);
creatorRouter.patch("/:id", updateCreator);
creatorRouter.delete("/:id", deleteCreator);

export default creatorRouter;
