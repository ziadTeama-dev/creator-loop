import mongoose from "mongoose";
import { creator } from "./creator.mjs";
import { Campaign } from "./campaign.mjs";
import { Outreach } from "./outreach.mjs";

// Keep the original prototype database name so existing local data remains visible.
const DEFAULT_MONGO_URI = "mongodb://127.0.0.1:27017/myapp";

const migrateLegacyCreatorFields = async () => {
    const legacyCreators = await creator.collection.find({
        $or: [
            { creatorname: { $exists: true } },
            { creatoremail: { $exists: true } },
            { creatorinstegram: { $exists: true } }
        ]
    }).toArray();

    if (legacyCreators.length === 0) return;

    const operations = legacyCreators.map((document) => {
        const fieldsToSet = {};

        if (!document.name && document.creatorname) {
            fieldsToSet.name = document.creatorname;
        }
        if (!document.email && document.creatoremail) {
            fieldsToSet.email = document.creatoremail;
        }
        if (!document.instagramUrl && document.creatorinstegram) {
            fieldsToSet.instagramUrl = document.creatorinstegram;
        }
        if (!document.status) {
            fieldsToSet.status = "not_contacted";
        }
        if (!document.createdAt) {
            fieldsToSet.createdAt = document._id?.getTimestamp?.() ?? new Date();
        }
        if (!document.updatedAt) {
            fieldsToSet.updatedAt = fieldsToSet.createdAt ?? new Date();
        }

        return {
            updateOne: {
                filter: { _id: document._id },
                update: {
                    $set: fieldsToSet,
                    $unset: {
                        creatorname: "",
                        creatoremail: "",
                        creatorinstegram: ""
                    }
                }
            }
        };
    });

    await creator.collection.bulkWrite(operations);
    console.log("Legacy creator records migrated: " + legacyCreators.length);
};

export const connection_mongo = async () => {
    const uri = process.env.CONNECTION_URL || DEFAULT_MONGO_URI;

    try {
        await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
        await migrateLegacyCreatorFields();
        // Wait for the unique campaign/creator index before accepting API requests.
        await Promise.all([Campaign.init(), Outreach.init()]);
        console.log("MongoDB connected successfully.");
    } catch (error) {
        console.error("MongoDB connection or migration failed:", error.message);
        throw error;
    }
};
