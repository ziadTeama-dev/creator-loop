import {
    addCampaignCreators as assignCreators,
    createCampaign as saveCampaign,
    deleteCampaign as removeCampaign,
    getCampaign as readCampaign,
    listCampaigns,
    removeCampaignCreator as removeAssignment,
    updateCampaign as editCampaign,
    updateCampaignCreator as editAssignment
} from "../services/campaignService.mjs";

/**
 * Campaign handlers only translate HTTP input/output. MongoDB queries,
 * validation, tenant scoping, and campaign rules live in campaignService.
 */
export const getCampaigns = async (req, res) => {
    const campaigns = await listCampaigns(req.user.workspaceId, req.query);

    return res.status(200).json({
        success: true,
        count: campaigns.length,
        data: campaigns
    });
};

export const getCampaignById = async (req, res) => {
    const campaign = await readCampaign(req.params.id, req.user.workspaceId);

    return res.status(200).json({
        success: true,
        data: campaign
    });
};

export const createCampaign = async (req, res) => {
    const campaign = await saveCampaign(req.body, req.user.workspaceId);

    return res.status(201).json({
        success: true,
        message: "Campaign created successfully.",
        data: campaign
    });
};

export const updateCampaign = async (req, res) => {
    const campaign = await editCampaign(
        req.params.id,
        req.body,
        req.user.workspaceId
    );

    return res.status(200).json({
        success: true,
        message: "Campaign updated successfully.",
        data: campaign
    });
};

export const deleteCampaign = async (req, res) => {
    await removeCampaign(req.params.id, req.user.workspaceId);

    return res.status(200).json({
        success: true,
        message: "Campaign and its creator assignments were deleted."
    });
};

export const addCampaignCreators = async (req, res) => {
    const result = await assignCreators(
        req.params.id,
        req.body,
        req.user.workspaceId
    );

    return res.status(200).json({
        success: true,
        message: `${result.addedCount} creator(s) added. Existing assignments were kept.`,
        data: result.records,
        addedCount: result.addedCount
    });
};

export const updateCampaignCreator = async (req, res) => {
    const updated = await editAssignment(
        req.params.id,
        req.params.outreachId,
        req.body,
        req.user.workspaceId
    );

    return res.status(200).json({
        success: true,
        message: "Campaign creator updated successfully.",
        data: updated
    });
};

export const removeCampaignCreator = async (req, res) => {
    await removeAssignment(
        req.params.id,
        req.params.outreachId,
        req.user.workspaceId
    );

    return res.status(200).json({
        success: true,
        message: "Creator removed from this campaign."
    });
};
