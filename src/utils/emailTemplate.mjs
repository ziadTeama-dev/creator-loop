/**
 * Build a minimal HTML alternative to the user's plain-text email.
 * The content is escaped and the platform does not append a branded signature;
 * the message should read as a personal email from the connected Gmail account.
 */
export const buildOutreachEmailHtml = (message) => {
    const paragraphs = String(message)
        .trim()
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
            const escaped = line.replace(/[&<>"']/g, (character) => ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#039;"
            }[character]));

            return '<p style="margin:0 0 14px;line-height:1.65;">' + escaped + '</p>';
        })
        .join("");

    return '<div style="margin:0;background:#ffffff;padding:8px 0;font-family:Arial,sans-serif;color:#202631;font-size:14px;">' +
        paragraphs +
        '</div>';
};
