// Keep permissions explicit and centralized so a role change does not require
// editing every controller. New permissions should be added here first.
export const ROLE_PERMISSIONS = Object.freeze({
    owner: Object.freeze([
        "creators:read", "creators:create", "creators:update", "creators:delete", "creators:email",
        "campaigns:read", "campaigns:create", "campaigns:update", "campaigns:delete",
        "members:manage", "workspace:manage"
    ]),
    admin: Object.freeze([
        "creators:read", "creators:create", "creators:update", "creators:delete", "creators:email",
        "campaigns:read", "campaigns:create", "campaigns:update", "campaigns:delete"
    ]),
    member: Object.freeze([
        "creators:read", "creators:create", "creators:update", "creators:email",
        "campaigns:read", "campaigns:create", "campaigns:update"
    ])
});

export const hasPermission = (role, permission) =>
    ROLE_PERMISSIONS[role]?.includes(permission) === true;

export const requirePermission = (permission) => (req, res, next) => {
    if (!req.user) {
        return res.status(401).json({ success: false, message: "Authentication is required." });
    }

    if (!hasPermission(req.user.role, permission)) {
        return res.status(403).json({ success: false, message: "You do not have permission to perform this action." });
    }

    return next();
};
