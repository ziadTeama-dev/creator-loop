import { Router } from "express";
import { requirePermission } from "../middleware/authorization.mjs";
import { asyncHandler } from "../utils/asyncHandler.mjs";
import { getFollowUps } from "../controllers/followUpController.mjs";

const followUpRouter = Router();

followUpRouter.get("/", requirePermission("campaigns:read"), asyncHandler(getFollowUps));

export default followUpRouter;
