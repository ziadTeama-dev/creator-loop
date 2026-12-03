/**
 * Convert known application and Mongoose errors into consistent API responses.
 * Unexpected server errors are logged in full but never exposed to clients.
 */
export const errorHandler = (error, _req, res, _next) => {
    if (error.type === "entity.parse.failed") {
        return res.status(400).json({
            success: false,
            message: "The request body contains invalid JSON."
        });
    }

    if (error.name === "ValidationError") {
        return res.status(400).json({
            success: false,
            message: "Please check the submitted information.",
            errors: Object.values(error.errors || {}).map((item) => item.message)
        });
    }

    if (error.name === "CastError") {
        return res.status(400).json({
            success: false,
            message: "The supplied identifier or value is invalid."
        });
    }

    if (error.code === 11000) {
        const duplicateEmail = Boolean(error.keyPattern?.email || error.keyValue?.email);
        return res.status(409).json({
            success: false,
            message: duplicateEmail
                ? "An account with this email already exists."
                : "A creator with this unique value already exists."
        });
    }

    const statusCode = Number.isInteger(error.statusCode) &&
        error.statusCode >= 400 && error.statusCode <= 599
        ? error.statusCode
        : 500;

    if (statusCode >= 500) {
        console.error("Request failed:", error);
    }

    return res.status(statusCode).json({
        success: false,
        message: statusCode >= 500
            ? "Something went wrong. Please try again."
            : error.message
    });
};
