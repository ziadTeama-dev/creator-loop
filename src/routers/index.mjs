import { Router } from "express";
import authRouter from "./authRouter.mjs";
import creatorRouter from "./creatorRouter.mjs";
import campaignRouter from "./campaignRouter.mjs";
import legacyCreatorRouter from "./legacyCreatorRouter.mjs";
import {
    authenticateAccessToken,
    csrfProtection,
    verifyRequestOrigin
} from "../middleware/auth.mjs";

const apiRouter = Router();

apiRouter.get("/health", (_req, res) => {
    res.status(200).json({
        success: true,
        message: "MarQuest API is running."
    });
});

// Authentication has its own public/protected route rules.
apiRouter.use("/auth", authRouter);

// Product routes share the same security boundary. Fine-grained permissions
// are applied inside each feature router before a controller is called.
apiRouter.use(
    "/creators",
    verifyRequestOrigin,
    authenticateAccessToken,
    csrfProtection,
    creatorRouter
);
apiRouter.use(
    "/campaigns",
    verifyRequestOrigin,
    authenticateAccessToken,
    csrfProtection,
    campaignRouter
);

// Backward-compatible creator endpoints use the exact same security checks.
apiRouter.use(
    "/legacy-creators",
    verifyRequestOrigin,
    authenticateAccessToken,
    csrfProtection,
    legacyCreatorRouter
);

export default apiRouter;
