import { Router } from "express";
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

campaignRouter.get("/", getCampaigns);
campaignRouter.post("/", createCampaign);
campaignRouter.get("/:id", getCampaignById);
campaignRouter.patch("/:id", updateCampaign);
campaignRouter.delete("/:id", deleteCampaign);
campaignRouter.post("/:id/creators", addCampaignCreators);
campaignRouter.patch("/:id/creators/:outreachId", updateCampaignCreator);
campaignRouter.delete("/:id/creators/:outreachId", removeCampaignCreator);

export default campaignRouter;
