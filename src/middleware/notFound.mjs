/**
 * API-first fallback: unknown routes return the same JSON shape as other errors.
 * Register this after all routes and before the error handler.
 */
export const notFound = (req, res) => {
    res.status(404).json({
        success: false,
        message: "The requested resource was not found."
    });
};
