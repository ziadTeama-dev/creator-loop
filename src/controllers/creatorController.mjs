import {
    createCreator,
    deleteCreator as removeCreator,
    getCreator,
    getCreatorStats as readCreatorStats,
    listCreators,
    updateCreator as editCreator
} from "../services/creatorService.mjs";

/**
 * Controllers are the HTTP boundary: they pass trusted request context to the
 * feature service and preserve the response contract consumed by the frontend.
 */
export const getCreators = async (req, res) => {
    const creators = await listCreators(req.user.workspaceId, req.query);

    return res.status(200).json({
        success: true,
        count: creators.length,
        data: creators
    });
};

export const getCreatorStats = async (req, res) => {
    const stats = await readCreatorStats(req.user.workspaceId);

    return res.status(200).json({
        success: true,
        data: stats
    });
};

export const getCreatorById = async (req, res) => {
    const creator = await getCreator(req.params.id, req.user.workspaceId);

    return res.status(200).json({
        success: true,
        data: creator
    });
};

export const addCreator = async (req, res) => {
    const creator = await createCreator(req.body, req.user.workspaceId);

    return res.status(201).json({
        success: true,
        message: "Creator created successfully.",
        data: creator
    });
};

export const updateCreator = async (req, res) => {
    const creator = await editCreator(
        req.params.id,
        req.body,
        req.user.workspaceId
    );

    return res.status(200).json({
        success: true,
        message: "Creator updated successfully.",
        data: creator
    });
};

export const deleteCreator = async (req, res) => {
    await removeCreator(req.params.id, req.user.workspaceId);

    return res.status(200).json({
        success: true,
        message: "Creator deleted successfully."
    });
};
