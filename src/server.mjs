import "dotenv/config";
import { connectDatabase } from "./config/database.mjs";
import { app } from "./app.mjs";

const port = Number(process.env.PORT) || 3000;

/**
 * Fail fast on unsafe production configuration before opening the database.
 */
const validateProductionConfig = () => {
    if (process.env.NODE_ENV !== "production") return;

    const secret = process.env.JWT_ACCESS_SECRET || "";
    if (
        secret.length < 32 ||
        /replace-with|change-me|example|your-secret/i.test(secret)
    ) {
        throw new Error("JWT_ACCESS_SECRET must contain at least 32 characters in production.");
    }

    const appOrigin = process.env.APP_ORIGIN;
    if (!appOrigin || new URL(appOrigin).protocol !== "https:") {
        throw new Error("APP_ORIGIN must be set to the public HTTPS origin in production.");
    }
};

/**
 * Start dependencies first, then expose the HTTP server.
 */
const startServer = async () => {
    try {
        validateProductionConfig();
        await connectDatabase();

        app.listen(port, () => {
            console.log(`MarQuest is running at http://localhost:${port}`);
        });
    } catch (error) {
        console.error("MarQuest startup failed:", error.message);
        process.exitCode = 1;
    }
};

void startServer();
