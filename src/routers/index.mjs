import { Router } from "express";
import authRouter from "./authRouter.mjs";
import creatorRouter from "./creatorRouter.mjs";
import campaignRouter from "./campaignRouter.mjs";
import followUpRouter from "./followUpRouter.mjs";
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

// Product routes share one security boundary. Fine-grained permissions live
// inside each feature router, immediately before its controller handlers.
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
apiRouter.use(
    "/follow-ups",
    verifyRequestOrigin,
    authenticateAccessToken,
    csrfProtection,
    followUpRouter
);

export default apiRouter;
