const state = {
    page: "overview",
    creators: [],
    stats: { total: 0, notContacted: 0, contacted: 0, replied: 0 },
    search: "",
    statusFilter: "all",
    sort: "newest",
    editingId: null,
    loading: false
};

const pageContent = document.getElementById("pageContent");
const pageHeading = document.getElementById("pageHeading");
const creatorModal = document.getElementById("creatorModal");
const creatorForm = document.getElementById("creatorForm");
const saveCreatorButton = document.getElementById("saveCreatorButton");
const saveButtonText = document.getElementById("saveButtonText");
const toastRegion = document.getElementById("toastRegion");
const sidebar = document.getElementById("sidebar");
const mobileScrim = document.getElementById("mobileScrim");
const API_BASE = "/api/creators";

const STATUS_LABELS = {
    not_contacted: "Not Contacted",
    contacted: "Contacted",
    replied: "Replied"
};

const icons = {
    people: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"></circle><path d="M3.5 19c.4-3 2.3-4.6 5.5-4.6s5.1 1.6 5.5 4.6M16 5.2a3.1 3.1 0 0 1 0 6.1M17 14.5c2 .5 3.2 2 3.5 4.5"></path></svg>',
    clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"></circle><path d="M12 7v5l3.2 2"></path></svg>',
    send: '<svg viewBox="0 0 24 24"><path d="m21 3-7.5 18-3.7-7.8L2 9.5 21 3Z"></path><path d="M9.8 13.2 21 3"></path></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.3 4.2L19 7"></path><circle cx="12" cy="12" r="9"></circle></svg>',
    search: '<svg viewBox="0 0 24 24"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 5 5"></path></svg>',
    edit: '<svg viewBox="0 0 24 24"><path d="m14 5 5 5M4 20l4.2-.8L19 8.4a2.1 2.1 0 0 0-3-3L5.2 16.2 4 20Z"></path></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3m3 0-.8 13H6.8L6 7m4 4v5m4-5v5"></path></svg>',
    arrow: '<svg viewBox="0 0 24 24"><path d="M5 12h13M13 6l6 6-6 6"></path></svg>'
};

const icon = (name) => icons[name] || "";

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
}[character]));

const initials = (name) => String(name || "?").trim().split(/\s+/).filter(Boolean).slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase()).join("") || "?";

const formatDate = (value) => {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(date);
};

const safeExternalUrl = (value) => {
    if (!value) return "";
    try {
        const parsed = new URL(value);
        return ["http:", "https:"].includes(parsed.protocol) ? parsed.href : "";
    } catch {
        return "";
    }
};

const statusBadge = (status) => {
    const safeStatus = STATUS_LABELS[status] ? status : "not_contacted";
    return '<span class="status-badge status-' + safeStatus + '">' + STATUS_LABELS[safeStatus] + "</span>";
};

const showToast = (message, type = "success") => {
    const toast = document.createElement("div");
    toast.className = "toast" + (type === "error" ? " toast-error" : "");
    const text = document.createElement("span");
    text.textContent = message;
    toast.append(text);
    toastRegion.append(toast);
    window.setTimeout(() => toast.remove(), 3600);
};

const apiRequest = async (url, options = {}) => {
    const method = String(options.method || "GET").toUpperCase();
    const csrfToken = document.cookie.split("; ").find((part) => part.startsWith("mq_csrf="))?.split("=")[1];
    const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
    if (!["GET", "HEAD", "OPTIONS"].includes(method) && csrfToken) {
        headers["x-csrf-token"] = decodeURIComponent(csrfToken);
    }

    // Access JWTs are short-lived. When one expires, rotate the refresh token
    // once and retry the original API request without interrupting the user.
    const send = () => fetch(url, { ...options, credentials: "same-origin", headers });
    let response = await send();
    if (response.status === 401 && !url.startsWith("/api/auth/") && !options.__retried) {
        const refreshResponse = await fetch("/api/auth/refresh", {
            method: "POST",
            credentials: "same-origin",
            headers: { "x-csrf-token": csrfToken ? decodeURIComponent(csrfToken) : "" }
        }).catch(() => null);
        if (refreshResponse?.ok) response = await send();
        else window.dispatchEvent(new CustomEvent("marquest:unauthorized"));
    }

    let result = {};
    try { result = await response.json(); } catch { result = {}; }

    if (!response.ok || result.success === false) {
        throw new Error(result.message || "The request could not be completed.");
    }
    return result;
};

const fetchWorkspace = async () => {
    state.loading = true;
    try {
        const [creatorsResponse, statsResponse] = await Promise.all([
            apiRequest(API_BASE + "?sort=newest"),
            apiRequest(API_BASE + "/stats")
        ]);
        state.creators = Array.isArray(creatorsResponse.data) ? creatorsResponse.data : [];
        state.stats = statsResponse.data || { total: 0, notContacted: 0, contacted: 0, replied: 0 };
        document.getElementById("sidebarCreatorCount").textContent = String(state.stats.total || 0);
        renderPage();
    } catch (error) {
        pageContent.innerHTML = '<div class="panel empty-state"><div class="empty-illustration">!</div><h3>Could not load your workspace</h3><p>' +
            escapeHtml(error.message) +
            '</p><button class="button button-primary" type="button" data-retry>Try again</button></div>';
        showToast(error.message, "error");
    } finally {
        state.loading = false;
    }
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

const renderPage = () => {
    document.querySelectorAll("[data-nav]").forEach((button) => {
        button.classList.toggle("is-active", button.dataset.nav === state.page);
    });
    if (state.page === "creators") renderCreators();
    else if (state.page === "campaigns" && window.campaignsUI) window.campaignsUI.render();
    else renderDashboard();
};

const setPage = (page) => {
    state.page = ["creators", "campaigns"].includes(page) ? page : "overview";
    sidebar.classList.remove("is-open");
    mobileScrim.classList.remove("is-visible");
    renderPage();
};

const clearFormErrors = () => document.querySelectorAll(".field-error").forEach((element) => { element.textContent = ""; });

const openCreatorModal = (creator = null) => {
    state.editingId = creator?._id || null;
    creatorForm.reset();
    clearFormErrors();
    document.getElementById("creatorName").value = creator?.name || "";
    document.getElementById("creatorEmail").value = creator?.email || "";
    document.getElementById("creatorInstagram").value = creator?.instagramUrl || "";
    document.getElementById("creatorYoutube").value = creator?.youtubeUrl || "";
    document.getElementById("creatorTiktok").value = creator?.tiktokUrl || "";
    document.getElementById("creatorNotes").value = creator?.notes || "";
    document.getElementById("modalTitle").textContent = creator ? "Edit creator" : "Add a creator";
    saveButtonText.textContent = creator ? "Save changes" : "Save creator";
    creatorModal.hidden = false;
    document.body.style.overflow = "hidden";
    window.setTimeout(() => document.getElementById("creatorName").focus(), 40);
};

const closeCreatorModal = () => {
    creatorModal.hidden = true;
    document.body.style.overflow = "";
    state.editingId = null;
    creatorForm.reset();
    clearFormErrors();
};

const validateForm = (payload) => {
    clearFormErrors();
    let valid = true;
    if (!payload.name || payload.name.length < 2) {
        document.querySelector('[data-error-for="name"]').textContent = "Enter a name with at least 2 characters.";
        valid = false;
    }
    if (payload.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) {
        document.querySelector('[data-error-for="email"]').textContent = "Enter a valid email address.";
        valid = false;
    }
    ["instagramUrl", "youtubeUrl", "tiktokUrl"].forEach((field) => {
        if (payload[field] && !safeExternalUrl(payload[field])) {
            document.querySelector('[data-error-for="' + field + '"]').textContent = "Use a complete http:// or https:// URL.";
            valid = false;
        }
    });
    return valid;
};

const submitCreatorForm = async (event) => {
    event.preventDefault();
    const payload = {
        name: document.getElementById("creatorName").value.trim(),
        email: document.getElementById("creatorEmail").value.trim(),
        instagramUrl: document.getElementById("creatorInstagram").value.trim(),
        youtubeUrl: document.getElementById("creatorYoutube").value.trim(),
        tiktokUrl: document.getElementById("creatorTiktok").value.trim(),
        notes: document.getElementById("creatorNotes").value.trim()
    };
    if (!validateForm(payload)) return;

    const isEditing = Boolean(state.editingId);
    saveCreatorButton.disabled = true;
    saveButtonText.textContent = isEditing ? "Saving..." : "Adding...";

    try {
        const url = isEditing ? API_BASE + "/" + encodeURIComponent(state.editingId) : API_BASE;
        await apiRequest(url, { method: isEditing ? "PATCH" : "POST", body: JSON.stringify(payload) });
        closeCreatorModal();
        await fetchWorkspace();
        showToast(isEditing ? "Creator details updated." : "Creator added to your workspace.");
    } catch (error) {
        showToast(error.message, "error");
    } finally {
        saveCreatorButton.disabled = false;
        saveButtonText.textContent = isEditing ? "Save changes" : "Save creator";
    }
};

const editCreator = (id) => {
    const creator = state.creators.find((item) => item._id === id);
    if (!creator) {
        showToast("This creator could not be found. Refresh and try again.", "error");
        return;
    }
    openCreatorModal(creator);
};

const deleteCreator = async (id) => {
    const creator = state.creators.find((item) => item._id === id);
    if (!creator) return;
    if (!window.confirm("Delete " + creator.name + " from your creator list? This cannot be undone.")) return;
    try {
        await apiRequest(API_BASE + "/" + encodeURIComponent(id), { method: "DELETE" });
        await fetchWorkspace();
        showToast("Creator deleted.");
    } catch (error) {
        showToast(error.message, "error");
    }
};

const updateCreatorStatus = async (id, status, selectElement) => {
    selectElement.disabled = true;
    try {
        await apiRequest(API_BASE + "/" + encodeURIComponent(id), {
            method: "PATCH",
            body: JSON.stringify({ status })
        });
        await fetchWorkspace();
        showToast("Outreach status updated.");
    } catch (error) {
        showToast(error.message, "error");
        await fetchWorkspace();
    }
};

document.addEventListener("click", (event) => {
    const navButton = event.target.closest("[data-nav]");
    if (navButton) { setPage(navButton.dataset.nav); return; }
    if (event.target.closest("[data-add-creator]") || event.target.closest("#topAddCreator")) { openCreatorModal(); return; }
    if (event.target.closest("[data-retry]")) { fetchWorkspace(); return; }
    const editButton = event.target.closest("[data-edit-id]");
    if (editButton) { editCreator(editButton.dataset.editId); return; }
    const deleteButton = event.target.closest("[data-delete-id]");
    if (deleteButton) { deleteCreator(deleteButton.dataset.deleteId); return; }
    if (event.target.closest("#closeCreatorModal") || event.target.closest("#cancelCreatorModal")) { closeCreatorModal(); return; }
    if (event.target === creatorModal) closeCreatorModal();
});

document.addEventListener("change", (event) => {
    if (event.target.id === "statusFilter") { state.statusFilter = event.target.value; renderCreators(); }
    if (event.target.id === "creatorSort") { state.sort = event.target.value; renderCreators(); }
    if (event.target.matches("[data-status-id]")) {
        updateCreatorStatus(event.target.dataset.statusId, event.target.value, event.target);
    }
});

document.addEventListener("input", (event) => {
    if (event.target.id === "creatorSearch") {
        const cursorPosition = event.target.selectionStart;
        state.search = event.target.value;
        renderCreators();
        const nextSearch = document.getElementById("creatorSearch");
        nextSearch.focus();
        nextSearch.setSelectionRange(cursorPosition, cursorPosition);
    }
});

creatorForm.addEventListener("submit", submitCreatorForm);
document.getElementById("mobileMenuButton").addEventListener("click", () => {
    sidebar.classList.add("is-open");
    mobileScrim.classList.add("is-visible");
});
mobileScrim.addEventListener("click", () => {
    sidebar.classList.remove("is-open");
    mobileScrim.classList.remove("is-visible");
});
document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !creatorModal.hidden) closeCreatorModal();
});

window.initializeMarQuest = fetchWorkspace;
