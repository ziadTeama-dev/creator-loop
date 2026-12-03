import { asyncHandler } from "../utils/asyncHandler.mjs";
import { Router } from "express";
import { requirePermission } from "../middleware/authorization.mjs";
import {
    addCampaignCreators,
    createCampaign,
    deleteCampaign,
    getCampaignById,
    getCampaigns,
    removeCampaignCreator,
    updateCampaign,
    updateCampaignCreator
} from "../controllers/campaignController.mjs";

const campaignRouter = Router();

campaignRouter.get("/", requirePermission("campaigns:read"), asyncHandler(getCampaigns));
campaignRouter.post("/", requirePermission("campaigns:create"), asyncHandler(createCampaign));
campaignRouter.get("/:id", requirePermission("campaigns:read"), asyncHandler(getCampaignById));
campaignRouter.patch("/:id", requirePermission("campaigns:update"), asyncHandler(updateCampaign));
campaignRouter.delete("/:id", requirePermission("campaigns:delete"), asyncHandler(deleteCampaign));
campaignRouter.post("/:id/creators", requirePermission("campaigns:update"), asyncHandler(addCampaignCreators));
campaignRouter.patch("/:id/creators/:outreachId", requirePermission("campaigns:update"), asyncHandler(updateCampaignCreator));
campaignRouter.delete("/:id/creators/:outreachId", requirePermission("campaigns:update"), asyncHandler(removeCampaignCreator));

export default campaignRouter;
