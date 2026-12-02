const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
}[character]));

/**
 * Convert plain text into a minimal HTML email.
 * User input is escaped before line breaks become markup, so arbitrary HTML
 * cannot be injected into the message through the composer.
 */
export const buildOutreachEmailHtml = (message, senderName) => {
    const paragraphs = String(message)
        .trim()
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => `<p style="margin:0 0 14px;line-height:1.65;">${escapeHtml(line)}</p>`)
        .join("");

    return [
        '<div style="margin:0;background:#f5f6f7;padding:32px 16px;font-family:Arial,sans-serif;color:#202631;">',
        '<div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e5e8eb;border-radius:12px;padding:28px;">',
        '<div style="margin-bottom:24px;font-size:18px;font-weight:700;letter-spacing:-.4px;">marquest<span style="color:#8bbd3e;">.</span></div>',
        `<div style="font-size:14px;">${paragraphs}</div>`,
        '<div style="margin-top:28px;padding-top:16px;border-top:1px solid #edf0f2;color:#7b8490;font-size:11px;line-height:1.5;">',
        `Sent by ${escapeHtml(senderName || "a MarQuest user")} using MarQuest.`,
        '</div></div></div>'
    ].join("");
};
