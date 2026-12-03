import { asyncHandler } from "../utils/asyncHandler.mjs";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import passport from "../config/passport.mjs";
import { getCurrentUser, login, logout, refreshSession, register } from "../controllers/authController.mjs";
import { authenticateAccessToken, csrfProtection, verifyRequestOrigin } from "../middleware/auth.mjs";

const authRouter = Router();

// In-memory throttling is enough for this single-instance MVP. A distributed
// deployment should move this limiter to a shared store such as Redis.
const authAttemptLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { success: false, message: "Too many attempts. Please wait a few minutes and try again." }
});

authRouter.post("/register", authAttemptLimiter, verifyRequestOrigin, asyncHandler(register));

authRouter.post("/login", authAttemptLimiter, verifyRequestOrigin, (req, res, next) => {
    // This wrapper lets Passport validate credentials without creating a server session.
    req.passportAuthenticate = (strategy, callback) =>
        passport.authenticate(strategy, { session: false }, callback)(req, res, next);
    return login(req, res, next);
});

authRouter.post("/refresh", verifyRequestOrigin, csrfProtection, asyncHandler(refreshSession));
authRouter.post("/logout", verifyRequestOrigin, csrfProtection, asyncHandler(logout));
authRouter.get("/me", authenticateAccessToken, asyncHandler(getCurrentUser));

export default authRouter;
