import { escapeHtml, safeExternalUrl, showToast } from "./js/shared/ui.js";
import { createCreatorViews } from "./js/creators/views.js";
import { createCreatorEmailUI } from "./js/creators/email.js";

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
const sidebar = document.getElementById("sidebar");
const mobileScrim = document.getElementById("mobileScrim");
const API_BASE = "/api/creators";
let workspaceLoadGeneration = 0;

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

const { renderDashboard, renderCreators } = createCreatorViews({
    state,
    pageContent,
    pageHeading,
    icon,
    statusLabels: STATUS_LABELS
});

const apiRequest = (url, options = {}) => {
    // Auth owns cookie handling and refresh synchronization for all app modules.
    return window.marquestRequest(url, options);
};

const fetchWorkspace = async () => {
    // Ignore responses started under an older signed-in account.
    const requestGeneration = ++workspaceLoadGeneration;
    state.loading = true;
    try {
        const [creatorsResponse, statsResponse] = await Promise.all([
            apiRequest(API_BASE + "?sort=newest"),
            apiRequest(API_BASE + "/stats")
        ]);
        if (requestGeneration !== workspaceLoadGeneration) return;
        state.creators = Array.isArray(creatorsResponse.data) ? creatorsResponse.data : [];
        state.stats = statsResponse.data || { total: 0, notContacted: 0, contacted: 0, replied: 0 };
        document.getElementById("sidebarCreatorCount").textContent = String(state.stats.total || 0);
        renderPage();
    } catch (error) {
        if (requestGeneration !== workspaceLoadGeneration) return;
        pageContent.innerHTML = '<div class="panel empty-state"><div class="empty-illustration">!</div><h3>Could not load your workspace</h3><p>' +
            escapeHtml(error.message) +
            '</p><button class="button button-primary" type="button" data-retry>Try again</button></div>';
        showToast(error.message, "error");
    } finally {
        if (requestGeneration === workspaceLoadGeneration) state.loading = false;
    }
};

const creatorEmailUI = createCreatorEmailUI({
    request: apiRequest,
    onSent: fetchWorkspace
});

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
    const emailButton = event.target.closest("[data-email-open]");
    if (emailButton) {
        const creator = state.creators.find((item) => String(item._id) === String(emailButton.dataset.emailOpen));
        if (creator) void creatorEmailUI.open(creator);
        return;
    }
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

// Invalidate pending tenant requests and clear every user-scoped view before
// a new account is shown. This prevents the previous workspace flashing on screen.
window.resetMarQuest = () => {
    workspaceLoadGeneration += 1;
    state.page = "overview";
    state.creators = [];
    state.stats = { total: 0, notContacted: 0, contacted: 0, replied: 0 };
    state.search = "";
    state.statusFilter = "all";
    state.sort = "newest";
    state.editingId = null;
    state.loading = false;
    closeCreatorModal();
    creatorEmailUI.close({ force: true });
    document.getElementById("sidebarCreatorCount").textContent = "0";
    pageHeading.textContent = "Overview";
    pageContent.innerHTML = '<div class="page-loading"><span class="loading-spinner"></span><span>Loading your workspace...</span></div>';
};
