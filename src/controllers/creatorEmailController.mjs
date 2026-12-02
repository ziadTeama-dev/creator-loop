import {
    listCreatorEmails,
    sendCreatorEmail
} from "../services/creatorEmailService.mjs";

/** Return the latest email messages for one creator in the caller's workspace. */
export const getCreatorEmails = async (req, res) => {
    const messages = await listCreatorEmails(
        req.params.id,
        req.user.workspaceId
    );

    return res.status(200).json({
        success: true,
        count: messages.length,
        data: messages
    });
};

/** Submit one creator email and return its provider acceptance record. */
export const sendCreatorEmailToCreator = async (req, res) => {
    const result = await sendCreatorEmail({
        creatorId: req.params.id,
        workspaceId: req.user.workspaceId,
        sender: {
            id: req.user.id,
            name: req.user.name,
            email: req.user.email
        },
        idempotencyKey: req.get("Idempotency-Key"),
        subject: req.body?.subject,
        message: req.body?.message
    });

    return res.status(result.duplicate ? 200 : 202).json({
        success: true,
        message: result.duplicate
            ? "This email was already accepted by the provider."
            : "Email accepted by the provider.",
        data: result.message,
        duplicate: result.duplicate
    });
};
