import {
    escapeHtml,
    formatDate,
    initials,
    safeExternalUrl
} from "../shared/ui.js";

/**
 * Build the read-only workspace views with the state and DOM nodes supplied
 * by the workspace controller. Event handling and data loading stay elsewhere.
 */
export const createCreatorViews = ({
    state,
    pageContent,
    pageHeading,
    icon,
    statusLabels
}) => {
    const STATUS_LABELS = statusLabels;

    const statusBadge = (status) => {
        const safeStatus = STATUS_LABELS[status] ? status : "not_contacted";
        return '<span class="status-badge status-' + safeStatus + '">' + STATUS_LABELS[safeStatus] + "</span>";
    };

    const renderStatCard = (label, value, description, iconName, className) =>
        '<article class="stat-card ' + className + '">' +
            '<div class="stat-top"><span class="stat-label">' + label + '</span><span class="stat-icon">' + icon(iconName) + '</span></div>' +
            '<strong class="stat-value">' + Number(value || 0) + '</strong>' +
            '<span class="stat-foot">' + description + '</span>' +
        '</article>';
    
    const renderRecentCreator = (creator, index) =>
        '<div class="recent-item">' +
            '<div class="creator-avatar avatar-' + (index % 5) + '">' + escapeHtml(initials(creator.name)) + '</div>' +
            '<div class="recent-copy"><strong>' + escapeHtml(creator.name) + '</strong><span>' +
                escapeHtml(creator.email || "No email added") + '</span></div>' +
            statusBadge(creator.status) +
        '</div>';
    
    const renderDashboard = () => {
        pageHeading.textContent = "Overview";
        const recentCreators = state.creators.slice(0, 5);
        const recentMarkup = recentCreators.length
            ? recentCreators.map(renderRecentCreator).join("")
            : '<div class="empty-state"><div class="empty-illustration">✳</div><h3>Your creator list starts here</h3><p>Add the creators you already know and keep your outreach organized from one place.</p><button class="button button-primary" type="button" data-add-creator>Add your first creator <span class="button-arrow">↗</span></button></div>';
    
        pageContent.innerHTML =
            '<section class="page-heading-row"><div class="page-heading-copy"><div class="eyebrow">YOUR WORKSPACE</div><h1>Good to see you again<span style="color:var(--accent)">.</span></h1><p>A little more structure for the people behind your next big opportunity.</p></div><button class="button button-primary" type="button" data-add-creator><span class="button-plus">+</span> Add creator</button></section>' +
            '<section class="stats-grid" aria-label="Outreach statistics">' +
                renderStatCard("Total creators", state.stats.total, "People in your network", "people", "stat-total") +
                renderStatCard("Not contacted", state.stats.notContacted, "Ready for your first reach-out", "clock", "") +
                renderStatCard("Contacted", state.stats.contacted, "You have made the first move", "send", "stat-contacted") +
                renderStatCard("Replied", state.stats.replied, "Conversations opened", "check", "stat-replied") +
            '</section><section class="content-grid">' +
                '<article class="panel"><div class="panel-header"><div><h2 class="panel-title">Recently added</h2><p class="panel-subtitle">The latest creators in your workspace</p></div><button class="text-link" type="button" data-nav="creators">View all creators →</button></div><div class="recent-list">' + recentMarkup + '</div></article>' +
                '<article class="panel panel-spotlight"><div class="spotlight-symbol">✳</div><div><h3>Build relationships, not spreadsheets.</h3><p>Keep contact details and outreach progress together, so every follow-up starts with context.</p></div><button class="text-link spotlight-link" type="button" data-nav="creators">Open creator list ' + icon("arrow") + '</button></article>' +
            '</section>';
    };
    
    const creatorSocialLinks = (creator) => {
        const links = [
            ["IG", creator.instagramUrl, "Instagram"],
            ["YT", creator.youtubeUrl, "YouTube"],
            ["TT", creator.tiktokUrl, "TikTok"]
        ].map(([label, value, title]) => {
            const url = safeExternalUrl(value);
            return url ? '<a class="social-link" href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer" aria-label="' + title + ' profile" title="' + title + '">' + label + '</a>' : "";
        }).filter(Boolean);
    
        return links.length ? '<div class="social-links">' + links.join("") + '</div>' : '<span class="no-social">—</span>';
    };
    
    const renderCreatorRow = (creator, index) => {
        const id = escapeHtml(creator._id);
        const status = STATUS_LABELS[creator.status] ? creator.status : "not_contacted";
        return '<tr>' +
            '<td><div class="table-creator"><div class="creator-avatar avatar-' + (index % 5) + '">' + escapeHtml(initials(creator.name)) + '</div><div class="table-creator-copy"><strong>' + escapeHtml(creator.name) + '</strong><span>' + escapeHtml(creator.notes || "No notes yet") + '</span></div></div></td>' +
            '<td class="contact-cell">' + escapeHtml(creator.email || "No email") + '</td>' +
            '<td>' + creatorSocialLinks(creator) + '</td>' +
            '<td><select class="status-select status-' + status + '" data-status-id="' + id + '" aria-label="Outreach status for ' + escapeHtml(creator.name) + '">' +
                '<option value="not_contacted"' + (status === "not_contacted" ? " selected" : "") + '>Not contacted</option>' +
                '<option value="contacted"' + (status === "contacted" ? " selected" : "") + '>Contacted</option>' +
                '<option value="replied"' + (status === "replied" ? " selected" : "") + '>Replied</option>' +
            '</select></td><td class="date-cell">' + formatDate(creator.createdAt) + '</td>' +
            '<td><div class="row-actions"><button class="action-button" type="button" data-edit-id="' + id + '" aria-label="Edit ' + escapeHtml(creator.name) + '" title="Edit">' + icon("edit") + '</button>' +
            '<button class="action-button email-action" type="button" data-email-open="' + id + '" aria-label="Email ' + escapeHtml(creator.name) + '" title="' + (creator.email ? "Send email" : "Add an email address first") + '"' + (creator.email ? "" : " disabled") + '>✉</button>' +
            '<button class="action-button action-delete" type="button" data-delete-id="' + id + '" aria-label="Delete ' + escapeHtml(creator.name) + '" title="Delete">' + icon("trash") + '</button></div></td></tr>';
    };
    
    const getVisibleCreators = () => {
        const search = state.search.trim().toLowerCase();
        return state.creators.filter((creator) => {
            const matchesSearch = !search ||
                String(creator.name || "").toLowerCase().includes(search) ||
                String(creator.email || "").toLowerCase().includes(search);
            const matchesStatus = state.statusFilter === "all" || creator.status === state.statusFilter;
            return matchesSearch && matchesStatus;
        }).sort((a, b) => {
            if (state.sort === "name_asc") return String(a.name).localeCompare(String(b.name));
            if (state.sort === "name_desc") return String(b.name).localeCompare(String(a.name));
            if (state.sort === "oldest") return new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
            return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
        });
    };
    
    const renderCreators = () => {
        pageHeading.textContent = "Creators";
        const creators = getVisibleCreators();
        const tableContent = creators.length
            ? creators.map(renderCreatorRow).join("")
            : '<tr><td colspan="6"><div class="empty-state"><div class="empty-illustration">⌕</div><h3>' +
                (state.creators.length ? "No creators match this view" : "Your creator list is empty") +
                '</h3><p>' + (state.creators.length ? "Try another search or status filter." : "Add the creators you already have in mind. You can track outreach as you go.") +
                '</p>' + (state.creators.length ? "" : '<button class="button button-primary" type="button" data-add-creator>Add your first creator</button>') +
                '</div></td></tr>';
    
        pageContent.innerHTML =
            '<section class="page-heading-row"><div class="page-heading-copy"><div class="eyebrow">YOUR NETWORK</div><h1>Creators<span style="color:var(--accent)">.</span></h1><p>Everyone you want to reach, all in one organized place.</p></div><button class="button button-primary" type="button" data-add-creator><span class="button-plus">+</span> Add creator</button></section>' +
            '<section class="creator-toolbar"><div class="toolbar-left"><label class="search-field">' + icon("search") + '<input id="creatorSearch" type="search" placeholder="Search name or email..." value="' + escapeHtml(state.search) + '" autocomplete="off"></label>' +
            '<select class="select-control" id="statusFilter" aria-label="Filter by status"><option value="all"' + (state.statusFilter === "all" ? " selected" : "") + '>All statuses</option>' +
            '<option value="not_contacted"' + (state.statusFilter === "not_contacted" ? " selected" : "") + '>Not contacted</option>' +
            '<option value="contacted"' + (state.statusFilter === "contacted" ? " selected" : "") + '>Contacted</option>' +
            '<option value="replied"' + (state.statusFilter === "replied" ? " selected" : "") + '>Replied</option></select></div>' +
            '<div class="toolbar-right"><select class="select-control" id="creatorSort" aria-label="Sort creators">' +
            '<option value="newest"' + (state.sort === "newest" ? " selected" : "") + '>Newest first</option>' +
            '<option value="oldest"' + (state.sort === "oldest" ? " selected" : "") + '>Oldest first</option>' +
            '<option value="name_asc"' + (state.sort === "name_asc" ? " selected" : "") + '>Name A–Z</option>' +
            '<option value="name_desc"' + (state.sort === "name_desc" ? " selected" : "") + '>Name Z–A</option></select><span class="filter-count">' + creators.length + ' shown</span></div></section>' +
            '<section class="panel table-panel"><div class="table-scroll"><table class="creators-table"><thead><tr><th>Creator</th><th>Email</th><th>Socials</th><th>Outreach status</th><th>Added</th><th>Actions</th></tr></thead><tbody>' + tableContent + '</tbody></table></div></section>';
    };

    return {
        renderDashboard,
        renderCreators
    };
};
