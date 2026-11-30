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

campaignRouter.get("/", requirePermission("campaigns:read"), getCampaigns);
campaignRouter.post("/", requirePermission("campaigns:create"), createCampaign);
campaignRouter.get("/:id", requirePermission("campaigns:read"), getCampaignById);
campaignRouter.patch("/:id", requirePermission("campaigns:update"), updateCampaign);
campaignRouter.delete("/:id", requirePermission("campaigns:delete"), deleteCampaign);
campaignRouter.post("/:id/creators", requirePermission("campaigns:update"), addCampaignCreators);
campaignRouter.patch("/:id/creators/:outreachId", requirePermission("campaigns:update"), updateCampaignCreator);
campaignRouter.delete("/:id/creators/:outreachId", requirePermission("campaigns:update"), removeCampaignCreator);

export default campaignRouter;
