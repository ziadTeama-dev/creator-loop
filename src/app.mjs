import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connection_mongo } from "./model/model.mjs";
import creatorRouter from "./routers/creatorRouter.mjs";
import campaignRouter from "./routers/campaignRouter.mjs";
import { addCreator, getCreators } from "./controllers/mediaController.mjs";

const app = express();
const port = Number(process.env.PORT) || 3000;
const currentDirectory = path.dirname(fileURLToPath(import.meta.url));
const publicDirectory = path.resolve(currentDirectory, "../public");

app.disable("x-powered-by");
app.use(express.json({ limit: "20kb" }));
app.use(express.urlencoded({ extended: false, limit: "20kb" }));

app.get("/api/health", (_req, res) => {
    res.status(200).json({ success: true, message: "MarQuest API is running." });
});

app.use("/api/creators", creatorRouter);
app.use("/api/campaigns", campaignRouter);

// Keep the original prototype URLs working for existing clients.
app.get("/Creators", getCreators);
app.post("/Creators/Create", addCreator);

app.use(express.static(publicDirectory));

app.use((req, res) => {
    res.status(404).json({ success: false, message: "The requested resource was not found." });
});

app.use((error, _req, res, _next) => {
    if (error.type === "entity.parse.failed") {
        return res.status(400).json({ success: false, message: "The request body contains invalid JSON." });
    }
    if (error.name === "ValidationError") {
        return res.status(400).json({
            success: false,
            message: "Please check the submitted creator information.",
            errors: Object.values(error.errors).map((item) => item.message)
        });
    }
    if (error.name === "CastError") {
        return res.status(400).json({ success: false, message: "The supplied identifier or value is invalid." });
    }
    if (error.code === 11000) {
        return res.status(409).json({ success: false, message: "A creator with this unique value already exists." });
    }

    const statusCode = Number.isInteger(error.statusCode) ? error.statusCode : 500;
    if (statusCode >= 500) console.error("Request failed:", error);

    return res.status(statusCode).json({
        success: false,
        message: statusCode >= 500 ? "Something went wrong. Please try again." : error.message
    });
});

const startServer = async () => {
    try {
        await connection_mongo();
        app.listen(port, () => console.log("MarQuest is running at http://localhost:" + port));
    } catch {
        console.error("MarQuest could not start because the database is unavailable.");
        process.exitCode = 1;
    }
};

startServer();
