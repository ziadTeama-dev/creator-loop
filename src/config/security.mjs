import helmet from "helmet";

/**
 * Build the HTTP security policy once, based on the deployment environment.
 * Local development stays compatible with http://localhost while production
 * enables HSTS and HTTPS upgrades.
 */
export const securityHeaders = () => {
    const isProduction = process.env.NODE_ENV === "production";

    return helmet({
        strictTransportSecurity: isProduction,
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                // The current interface loads its font files from Google Fonts.
                styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
                fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
                imgSrc: ["'self'", "data:", "https:"],
                scriptSrc: ["'self'"],
                objectSrc: ["'none'"],
                baseUri: ["'self'"],
                frameAncestors: ["'none'"],
                upgradeInsecureRequests: isProduction ? [] : null
            }
        }
    });
};
