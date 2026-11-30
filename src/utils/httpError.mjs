/**
 * Represents an expected HTTP failure.
 *
 * Services throw this when a request violates a business rule. The centralized
 * error middleware converts it into the public JSON response.
 */
export class HttpError extends Error {
    constructor(statusCode, message, options = {}) {
        super(message, options);
        this.name = "HttpError";
        this.statusCode = statusCode;
        this.isOperational = true;
    }
}
