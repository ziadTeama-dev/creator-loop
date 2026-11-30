import mongoose from "mongoose";
import { creator } from "./creator.mjs";
import { Campaign } from "./campaign.mjs";
import { Outreach } from "./outreach.mjs";
import { User } from "./user.mjs";
import { Workspace } from "./workspace.mjs";
import { AuthSession } from "./authSession.mjs";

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

// Give all records that existed before multi-user authentication a single
// legacy workspace. The first account created can claim this workspace; all
// later accounts receive a separate one. Existing records are never deleted.
const migrateDataIntoLegacyWorkspace = async () => {
    const missingWorkspace = {
        $or: [{ workspaceId: { $exists: false } }, { workspaceId: null }]
    };

    // Do not create an empty legacy workspace on every restart after the first
    // owner has claimed the old data. Create one only if old records still exist.
    let legacyWorkspace = await Workspace.findOne({ isLegacy: true, owner: null });
    if (!legacyWorkspace) {
        const [legacyCreators, legacyCampaigns, legacyOutreach] = await Promise.all([
            creator.collection.countDocuments(missingWorkspace),
            Campaign.collection.countDocuments(missingWorkspace),
            Outreach.collection.countDocuments(missingWorkspace)
        ]);
        if (legacyCreators + legacyCampaigns + legacyOutreach === 0) return;

        legacyWorkspace = await Workspace.create({
            name: "MarQuest Legacy Workspace",
            owner: null,
            isLegacy: true
        });
    }

    // Native updates also cover documents written before workspaceId existed.
    const [creators, campaigns, outreach] = await Promise.all([
        creator.collection.updateMany(missingWorkspace, { $set: { workspaceId: legacyWorkspace._id } }),
        Campaign.collection.updateMany(missingWorkspace, { $set: { workspaceId: legacyWorkspace._id } }),
        Outreach.collection.updateMany(missingWorkspace, { $set: { workspaceId: legacyWorkspace._id } })
    ]);

    const migrated = creators.modifiedCount + campaigns.modifiedCount + outreach.modifiedCount;
    if (migrated > 0) console.log("Existing MarQuest records assigned to the legacy workspace: " + migrated);
};

export const connection_mongo = async () => {
    const uri = process.env.CONNECTION_URL || DEFAULT_MONGO_URI;

    try {
        await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
        await migrateLegacyCreatorFields();
        await migrateDataIntoLegacyWorkspace();
        // Build unique and lookup indexes before opening the HTTP listener.
        await Promise.all([creator.init(), Campaign.init(), Outreach.init(), User.init(), Workspace.init(), AuthSession.init()]);
        console.log("MongoDB connected successfully.");
    } catch (error) {
        console.error("MongoDB connection or migration failed:", error.message);
        throw error;
    }
};
