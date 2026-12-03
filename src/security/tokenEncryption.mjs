import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { HttpError } from "../utils/httpError.mjs";

const getEncryptionKey = () => {
    const configuredKey = process.env.GMAIL_TOKEN_ENCRYPTION_KEY || "";
    const key = Buffer.from(configuredKey, "base64");

    if (
        key.length !== 32 ||
        key.toString("base64").replace(/=+$/, "") !== configuredKey.replace(/=+$/, "")
    ) {
        throw new HttpError(
            503,
            "Gmail token encryption is not configured. Set a valid 32-byte base64 GMAIL_TOKEN_ENCRYPTION_KEY."
        );
    }

    return key;
};

/**
 * Encrypt OAuth refresh tokens with AES-256-GCM.
 * The version prefix allows the storage format to evolve without ambiguity.
 */
export const validateTokenEncryptionKey = () => {
    getEncryptionKey();
    return true;
};

export const encryptSecret = (plainText) => {
    if (typeof plainText !== "string" || !plainText) {
        throw new HttpError(400, "A non-empty token is required.");
    }

    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
    const encrypted = Buffer.concat([
        cipher.update(plainText, "utf8"),
        cipher.final()
    ]);
    const authTag = cipher.getAuthTag();

    return [
        "v1",
        iv.toString("base64url"),
        authTag.toString("base64url"),
        encrypted.toString("base64url")
    ].join(".");
};

/** Decrypt only values produced by the current authenticated storage format. */
export const decryptSecret = (encoded) => {
    if (typeof encoded !== "string") {
        throw new HttpError(500, "The stored Gmail authorization is invalid.");
    }

    const [version, ivValue, tagValue, dataValue] = encoded.split(".");
    if (version !== "v1" || !ivValue || !tagValue || !dataValue) {
        throw new HttpError(500, "The stored Gmail authorization has an unsupported format.");
    }

    try {
        const decipher = createDecipheriv(
            "aes-256-gcm",
            getEncryptionKey(),
            Buffer.from(ivValue, "base64url")
        );
        decipher.setAuthTag(Buffer.from(tagValue, "base64url"));

        return Buffer.concat([
            decipher.update(Buffer.from(dataValue, "base64url")),
            decipher.final()
        ]).toString("utf8");
    } catch {
        throw new HttpError(500, "The stored Gmail authorization could not be decrypted. Check the encryption key.");
    }
};
