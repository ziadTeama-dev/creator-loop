/**
 * Small browser-side helpers shared by workspace and campaign features.
 * Keeping formatting, escaping, URL safety, and notifications here avoids
 * subtly different implementations in each screen.
 */

export const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
}[character]));

export const initials = (name) => String(name || "?")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("") || "?";

export const formatDate = (value) => {
    if (!value) return "—";

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";

    return new Intl.DateTimeFormat(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric"
    }).format(date);
};

/** Return a normalized HTTP(S) URL, or an empty string for unsafe/invalid input. */
export const safeExternalUrl = (value) => {
    if (!value) return "";

    try {
        const parsed = new URL(value);
        return ["http:", "https:"].includes(parsed.protocol) ? parsed.href : "";
    } catch {
        return "";
    }
};

/** Add an accessible toast to the application's shared notification region. */
export const showToast = (message, type = "success") => {
    const region = document.getElementById("toastRegion");
    if (!region) return;

    const toast = document.createElement("div");
    toast.className = "toast" + (type === "error" ? " toast-error" : "");

    const text = document.createElement("span");
    text.textContent = message;
    toast.append(text);
    region.append(toast);

    window.setTimeout(() => toast.remove(), 3600);
};
