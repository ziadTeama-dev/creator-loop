import mongoose from "mongoose";
import { creator } from "../model/creator.mjs";
import { Campaign } from "../model/campaign.mjs";
import { Outreach } from "../model/outreach.mjs";
import { User } from "../model/user.mjs";
import { Workspace } from "../model/workspace.mjs";
import { AuthSession } from "../model/authSession.mjs";
import { EmailMessage } from "../model/emailMessage.mjs";
import { GmailConnection } from "../model/gmailConnection.mjs";
import { GmailOAuthState } from "../model/gmailOAuthState.mjs";

// Keep the prototype database name so existing installations retain their data.
const DEFAULT_MONGO_URI = "mongodb://127.0.0.1:27017/myapp";

/**
 * Convert fields used by the original creator prototype to the current schema.
 * This is intentionally an in-place migration: existing documents are preserved.
 */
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

        if (!document.name && document.creatorname) fieldsToSet.name = document.creatorname;
        if (!document.email && document.creatoremail) fieldsToSet.email = document.creatoremail;
        if (!document.instagramUrl && document.creatorinstegram) {
            fieldsToSet.instagramUrl = document.creatorinstegram;
        }
        if (!document.status) fieldsToSet.status = "not_contacted";
        if (!document.createdAt) {
            fieldsToSet.createdAt = document._id?.getTimestamp?.() ?? new Date();
        }
        if (!document.updatedAt) fieldsToSet.updatedAt = fieldsToSet.createdAt ?? new Date();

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
    console.log(`Migrated legacy creator fields for ${legacyCreators.length} record(s).`);
};

/**
 * Assign pre-authentication records to one legacy workspace.
 * The first owner account can claim it; later accounts get isolated workspaces.
 */
const migrateDataIntoLegacyWorkspace = async () => {
    const missingWorkspace = {
        $or: [{ workspaceId: { $exists: false } }, { workspaceId: null }]
    };

    let legacyWorkspace = await Workspace.findOne({ isLegacy: true, owner: null });

    if (!legacyWorkspace) {
        const [creatorCount, campaignCount, outreachCount] = await Promise.all([
            creator.collection.countDocuments(missingWorkspace),
            Campaign.collection.countDocuments(missingWorkspace),
            Outreach.collection.countDocuments(missingWorkspace)
        ]);

        if (creatorCount + campaignCount + outreachCount === 0) return;

        legacyWorkspace = await Workspace.create({
            name: "MarQuest Legacy Workspace",
            owner: null,
            isLegacy: true
        });
    }

    const [creators, campaigns, outreach] = await Promise.all([
        creator.collection.updateMany(missingWorkspace, {
            $set: { workspaceId: legacyWorkspace._id }
        }),
        Campaign.collection.updateMany(missingWorkspace, {
            $set: { workspaceId: legacyWorkspace._id }
        }),
        Outreach.collection.updateMany(missingWorkspace, {
            $set: { workspaceId: legacyWorkspace._id }
        })
    ]);

    const migrated = creators.modifiedCount + campaigns.modifiedCount + outreach.modifiedCount;
    if (migrated > 0) {
        console.log(`Assigned ${migrated} existing record(s) to the legacy workspace.`);
    }
};

/**
 * Connect to MongoDB, preserve old data, then wait for all model indexes.
 * The HTTP listener must not accept traffic before these steps have succeeded.
 */
export const connectDatabase = async () => {
    const uri = process.env.CONNECTION_URL || DEFAULT_MONGO_URI;

    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    await migrateLegacyCreatorFields();
    await migrateDataIntoLegacyWorkspace();

    await Promise.all([
        creator.init(),
        Campaign.init(),
        Outreach.init(),
        User.init(),
        Workspace.init(),
        AuthSession.init(),
        EmailMessage.init(),
        GmailConnection.init(),
        GmailOAuthState.init()
    ]);

    console.log("MongoDB connected and model indexes are ready.");
};
