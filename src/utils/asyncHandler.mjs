/**
 * Forwards rejected async route handlers to Express' central error middleware.
 *
 * Keeping this wrapper at the router boundary means controllers can focus on
 * request/response mapping instead of repeating try/catch in every endpoint.
 */
export const asyncHandler = (handler) => (req, res, next) =>
    Promise.resolve(handler(req, res, next)).catch(next);
