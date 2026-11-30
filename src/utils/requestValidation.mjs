import mongoose from "mongoose";
import { HttpError } from "./httpError.mjs";

/** Reject absent, array, or primitive request bodies where an object is required. */
export const assertObjectBody = (body) => {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        throw new HttpError(400, "A valid JSON object is required.");
    }
};

/** Validate Mongo IDs before they reach Mongoose so the API can return a clear 400. */
export const assertObjectId = (id, label = "Record") => {
    if (!mongoose.isValidObjectId(id)) {
        throw new HttpError(400, `The ${label.toLowerCase()} ID is invalid.`);
    }
};

/** Copy only explicitly editable fields; never pass arbitrary client properties to a model. */
export const pickFields = (body, fields, normalize = (value) => value) => {
    const payload = {};

    for (const field of fields) {
        if (Object.prototype.hasOwnProperty.call(body, field)) {
            payload[field] = normalize(field, body[field]);
        }
    }

    return payload;
};

/** Escape search input so it is treated literally, not as a user-supplied regex. */
export const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
