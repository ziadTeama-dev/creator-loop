import { getFollowUps as readFollowUps } from "../services/followUpService.mjs";

export const getFollowUps = async (req, res) => {
    const result = await readFollowUps(req.user.workspaceId, req.query);

    return res.status(200).json({
        success: true,
        data: result
    });
};
