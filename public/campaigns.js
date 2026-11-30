(() => {
    const root = document.getElementById("pageContent");
    const heading = document.getElementById("pageHeading");
    const toastRegion = document.getElementById("toastRegion");
    const API = "/api/campaigns";
    const CREATOR_API = "/api/creators";
    const CAMPAIGN_STATUSES = ["draft", "active", "completed", "archived"];
    const OUTREACH_STATUSES = {
        not_contacted: "Not contacted",
        contacted: "Contacted",
        replied: "Replied"
    };
    const state = {
        campaigns: [],
        creators: [],
        loaded: false,
        loading: false,
        activeId: null,
        detail: null,
        search: "",
        status: "all",
        saving: false
    };

    const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
    }[character]));

    const formatDate = (value) => {
        if (!value) return "—";
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? "—" :
            new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(date);
    };

    const safeUrl = (value) => {
        if (!value) return "";
        try {
            const parsed = new URL(value);
            return ["http:", "https:"].includes(parsed.protocol) ? parsed.href : "";
        } catch {
            return "";
        }
    };

    const notify = (message, error = false) => {
        const toast = document.createElement("div");
        toast.className = "toast" + (error ? " toast-error" : "");
        const text = document.createElement("span");
        text.textContent = message;
        toast.append(text);
        toastRegion.append(toast);
        window.setTimeout(() => toast.remove(), 3600);
    };

    const request = async (url, options = {}) => {
        const method = String(options.method || "GET").toUpperCase();
        const csrfToken = document.cookie.split("; ").find((part) => part.startsWith("mq_csrf="))?.split("=")[1];
        const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
        if (!["GET", "HEAD", "OPTIONS"].includes(method) && csrfToken) {
            headers["x-csrf-token"] = decodeURIComponent(csrfToken);
        }

        const send = () => fetch(url, { ...options, credentials: "same-origin", headers });
        let response = await send();
        if (response.status === 401 && !url.startsWith("/api/auth/") && !options.__retried) {
            const refreshed = await fetch("/api/auth/refresh", {
                method: "POST",
                credentials: "same-origin",
                headers: { "x-csrf-token": csrfToken ? decodeURIComponent(csrfToken) : "" }
            }).catch(() => null);
            if (refreshed?.ok) response = await send();
            else window.dispatchEvent(new CustomEvent("marquest:unauthorized"));
        }
        let result = {};
        try { result = await response.json(); } catch { result = {}; }
        if (!response.ok || result.success === false) {
            throw new Error(result.message || "The request could not be completed.");
        }
        return result;
    };

    const statusLabel = (status) => String(status || "draft").replaceAll("_", " ");
    const getStats = (stats = {}) => [
        ["Total creators", stats.total || 0],
        ["Not contacted", stats.notContacted || 0],
        ["Contacted", stats.contacted || 0],
        ["Replied", stats.replied || 0]
    ];

    const loadCampaigns = async () => {
        state.loading = true;
        renderLoading();
        try {
            const response = await request(API);
            state.campaigns = Array.isArray(response.data) ? response.data : [];
            state.loaded = true;
            renderList();
        } catch (error) {
            renderError(error.message);
            notify(error.message, true);
        } finally {
            state.loading = false;
        }
    };

    const renderLoading = () => {
        heading.textContent = "Campaigns";
        root.innerHTML = '<div class="page-loading"><span class="loading-spinner"></span><span>Loading your campaigns...</span></div>';
    };

    const renderError = (message) => {
        root.innerHTML = '<section class="panel empty-state"><div class="empty-illustration">!</div><h3>Could not load campaigns</h3><p>' +
            escapeHtml(message) + '</p><button class="button button-primary" type="button" data-campaign-retry>Try again</button></section>';
    };

    const renderEmpty = (title, description, button = true) =>
        '<div class="campaign-empty"><div class="empty-illustration">✳</div><h3>' + title + '</h3><p>' +
        description + '</p>' + (button ? '<button class="button button-primary" type="button" data-campaign-create><span class="button-plus">+</span> Create your first campaign</button>' : '') + '</div>';

    const renderCard = (campaign) => {
        const stats = campaign.stats || {};
        return '<article class="campaign-card" data-campaign-open="' + escapeHtml(campaign._id) + '" tabindex="0" role="button" aria-label="Open campaign ' + escapeHtml(campaign.name) + '">' +
            '<div class="campaign-card-top"><span class="campaign-status ' + escapeHtml(campaign.status) + '">' + escapeHtml(statusLabel(campaign.status)) + '</span>' +
            '<div class="campaign-actions"><button class="action-button" type="button" data-campaign-edit="' + escapeHtml(campaign._id) + '" aria-label="Edit campaign" title="Edit">✎</button>' +
            '<button class="action-button action-delete" type="button" data-campaign-delete="' + escapeHtml(campaign._id) + '" aria-label="Delete campaign" title="Delete">×</button></div></div>' +
            '<h3>' + escapeHtml(campaign.name) + '</h3><div class="campaign-game">' + escapeHtml(campaign.gameName) +
            (campaign.genre ? ' · ' + escapeHtml(campaign.genre) : '') + '</div><p class="campaign-description">' +
            escapeHtml(campaign.description || campaign.goal || "No campaign description added yet.") + '</p>' +
            '<div class="campaign-mini-stats"><div><strong>' + Number(stats.total || 0) + '</strong><span>Creators</span></div>' +
            '<div><strong>' + Number(stats.contacted || 0) + '</strong><span>Contacted</span></div>' +
            '<div><strong>' + Number(stats.replied || 0) + '</strong><span>Replies</span></div></div>' +
            '<div class="campaign-card-footer"><span>' + (campaign.startDate ? 'Starts ' + formatDate(campaign.startDate) : 'No start date') + '</span><span>Open campaign ↗</span></div></article>';
    };

    const renderList = () => {
        heading.textContent = "Campaigns";
        state.activeId = null;
        state.detail = null;
        const search = state.search.trim().toLowerCase();
        const visible = state.campaigns.filter((campaign) => {
            const matchesSearch = !search || [campaign.name, campaign.gameName, campaign.genre]
                .some((value) => String(value || "").toLowerCase().includes(search));
            return matchesSearch && (state.status === "all" || campaign.status === state.status);
        });
        root.innerHTML =
            '<section class="page-heading-row"><div class="page-heading-copy"><div class="eyebrow">MARKETING WORKSPACE</div><h1>Campaigns<span style="color:var(--accent)">.</span></h1><p>Plan each game promotion and keep every creator relationship tied to the right campaign.</p></div>' +
            '<button class="button button-primary" type="button" data-campaign-create><span class="button-plus">+</span> New campaign</button></section>' +
            '<section class="campaign-toolbar"><label class="search-field"><svg viewBox="0 0 24 24"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 5 5"></path></svg><input id="campaignSearch" type="search" placeholder="Search campaigns or games..." value="' + escapeHtml(state.search) + '"></label>' +
            '<select class="select-control" id="campaignStatusFilter" aria-label="Filter campaigns"><option value="all"' + (state.status === "all" ? " selected" : "") + '>All statuses</option>' +
            CAMPAIGN_STATUSES.map((status) => '<option value="' + status + '"' + (state.status === status ? " selected" : "") + '>' + statusLabel(status) + '</option>').join("") +
            '</select></section>' +
            (visible.length ? '<section class="campaign-grid">' + visible.map(renderCard).join("") + '</section>' :
                '<section class="panel">' + renderEmpty(state.campaigns.length ? "No campaigns match this view" : "Your next launch starts here",
                    state.campaigns.length ? "Try another search term or status filter." : "Create a campaign for your game, then add creators you want to reach.", !state.campaigns.length) + '</section>');
    };

    const renderDetail = () => {
        const data = state.detail;
        if (!data) return renderLoading();
        const campaign = data.campaign;
        const stats = data.stats || {};
        const records = Array.isArray(data.creators) ? data.creators.filter((record) => record.creator) : [];
        heading.textContent = campaign.name;
        const links = [
            ["Steam page", campaign.steamUrl],
            ["Demo", campaign.demoUrl],
            ["Trailer", campaign.trailerUrl],
            ["Press kit", campaign.pressKitUrl]
        ].map(([label, value]) => safeUrl(value) ? '<a href="' + escapeHtml(safeUrl(value)) + '" target="_blank" rel="noopener noreferrer">' + label + ' ↗</a>' : "").filter(Boolean).join("");
        const creatorRows = records.length ? records.map((record) => {
            const creator = record.creator;
            const platforms = [
                safeUrl(creator.youtubeUrl) ? "YouTube" : "",
                safeUrl(creator.instagramUrl) ? "Instagram" : "",
                safeUrl(creator.tiktokUrl) ? "TikTok" : ""
            ].filter(Boolean).join(", ") || "—";
            return '<tr><td><div class="table-creator"><div class="creator-avatar">' + escapeHtml(String(creator.name || "?").trim().split(/\s+/).map((part) => part[0]).slice(0,2).join("").toUpperCase()) + '</div><div class="table-creator-copy"><strong>' + escapeHtml(creator.name) + '</strong><span>' + escapeHtml(creator.email || "No email") + '</span></div></div></td>' +
                '<td>' + escapeHtml(platforms) + '</td><td><select class="status-select status-' + escapeHtml(record.status) + '" data-outreach-status="' + escapeHtml(record._id) + '">' +
                Object.entries(OUTREACH_STATUSES).map(([value, label]) => '<option value="' + value + '"' + (record.status === value ? " selected" : "") + '>' + label + '</option>').join("") +
                '</select></td><td><div class="campaign-note-editor"><textarea maxlength="1200" data-outreach-notes="' + escapeHtml(record._id) + '" aria-label="Notes for ' + escapeHtml(creator.name) + '" placeholder="Add campaign notes...">' + escapeHtml(record.notes || "") + '</textarea><button type="button" data-save-notes="' + escapeHtml(record._id) + '">Save</button></div></td>' +
                '<td><button class="action-button action-delete" type="button" data-campaign-remove="' + escapeHtml(record._id) + '" aria-label="Remove ' + escapeHtml(creator.name) + '" title="Remove from campaign">×</button></td></tr>';
        }).join("") : '<tr><td colspan="5"><div class="empty-state"><div class="empty-illustration">✳</div><h3>No creators in this campaign yet</h3><p>Add creators from your existing network to start tracking this campaign.</p></div></td></tr>';

        root.innerHTML =
            '<section class="campaign-detail-top"><div class="campaign-detail-copy"><button class="campaign-link-back" type="button" data-campaign-back>← All campaigns</button><div style="margin-top:13px"><span class="campaign-status ' + escapeHtml(campaign.status) + '">' + escapeHtml(statusLabel(campaign.status)) + '</span></div><h1>' + escapeHtml(campaign.name) + '</h1><p>' + escapeHtml(campaign.gameName) + (campaign.genre ? ' · ' + escapeHtml(campaign.genre) : '') + '</p></div>' +
            '<div class="campaign-detail-actions"><button class="button button-ghost" type="button" data-campaign-edit="' + escapeHtml(campaign._id) + '">Edit campaign</button><button class="button button-primary" type="button" data-campaign-add-creators>+ Add creators</button></div></section>' +
            '<section class="campaign-stats-grid">' +
            getStats(stats).map(([label, value]) => '<article class="campaign-stat"><strong>' + Number(value) + '</strong><span>' + label + '</span></article>').join("") +
            '<article class="campaign-stat"><strong>' + Number(stats.replyRate || 0) + '%</strong><span>Reply rate</span></article></section>' +
            '<section class="campaign-overview"><article class="campaign-info-panel"><h3>Campaign overview</h3><div class="campaign-meta">' +
            '<div><span>Campaign goal</span><strong>' + escapeHtml(campaign.goal || "Not specified") + '</strong></div>' +
            '<div><span>Campaign dates</span><strong>' + formatDate(campaign.startDate) + ' — ' + formatDate(campaign.endDate) + '</strong></div>' +
            '<div><span>Created</span><strong>' + formatDate(campaign.createdAt) + '</strong></div>' +
            '<div><span>Last updated</span><strong>' + formatDate(campaign.updatedAt) + '</strong></div></div>' +
            (campaign.description ? '<p>' + escapeHtml(campaign.description) + '</p>' : '') +
            (links ? '<div class="campaign-links">' + links + '</div>' : '<p>No game links added yet.</p>') + '</article>' +
            '<article class="campaign-info-panel"><h3>Game details</h3><div class="campaign-meta"><div><span>Game</span><strong>' + escapeHtml(campaign.gameName) + '</strong></div><div><span>Genre</span><strong>' + escapeHtml(campaign.genre || "Not specified") + '</strong></div></div><p>Keep this campaign focused on the creators and outreach activity supporting this game.</p></article></section>' +
            '<section class="panel campaign-section"><div class="panel-header"><div><h2 class="panel-title">Campaign creators</h2><p class="panel-subtitle">Outreach status and notes are stored separately for this campaign.</p></div><button class="button button-primary button-small" type="button" data-campaign-add-creators>+ Add creators</button></div>' +
            '<div class="table-scroll"><table class="creators-table campaign-table"><thead><tr><th>Creator</th><th>Platforms</th><th>Outreach status</th><th>Campaign notes</th><th></th></tr></thead><tbody>' + creatorRows + '</tbody></table></div></section>';
    };

    const openCampaignForm = (campaign = null) => {
        const value = (field) => escapeHtml(campaign?.[field] || "");
        const statusOptions = CAMPAIGN_STATUSES.map((status) => '<option value="' + status + '"' + ((campaign?.status || "draft") === status ? " selected" : "") + '>' + statusLabel(status) + '</option>').join("");
        const modal = document.createElement("div");
        modal.className = "modal-backdrop";
        modal.id = "campaignModal";
        modal.innerHTML =
            '<section class="creator-modal campaign-modal" role="dialog" aria-modal="true" aria-labelledby="campaignModalTitle"><div class="modal-header"><div><div class="eyebrow">CAMPAIGN DETAILS</div><h2 id="campaignModalTitle">' + (campaign ? "Edit campaign" : "Create a campaign") + '</h2><p>Set up the game promotion you want to manage.</p></div><button class="icon-button" type="button" data-campaign-cancel aria-label="Close dialog">×</button></div>' +
            '<form id="campaignForm" data-edit-id="' + escapeHtml(campaign?._id || "") + '" novalidate><div class="campaign-form-grid">' +
            '<label class="field"><span>Campaign name <b>*</b></span><input name="name" maxlength="100" required value="' + value("name") + '" placeholder="e.g. Demo Launch"></label>' +
            '<label class="field"><span>Game name <b>*</b></span><input name="gameName" maxlength="100" required value="' + value("gameName") + '" placeholder="e.g. Creepy Road"></label>' +
            '<label class="field"><span>Genre</span><input name="genre" maxlength="80" value="' + value("genre") + '" placeholder="Horror, Roguelike..."></label>' +
            '<label class="field"><span>Campaign status</span><select name="status">' + statusOptions + '</select></label>' +
            '<label class="field field-full"><span>Campaign goal</span><input name="goal" maxlength="300" value="' + value("goal") + '" placeholder="Build awareness for the demo launch"></label>' +
            '<label class="field field-full"><span>Description</span><textarea name="description" maxlength="2000" rows="3" placeholder="What are you promoting?">' + value("description") + '</textarea></label>' +
            '<label class="field"><span>Start date</span><input name="startDate" type="date" value="' + (campaign?.startDate ? escapeHtml(String(campaign.startDate).slice(0,10)) : '') + '"></label>' +
            '<label class="field"><span>End date</span><input name="endDate" type="date" value="' + (campaign?.endDate ? escapeHtml(String(campaign.endDate).slice(0,10)) : '') + '"></label>' +
            '<label class="field"><span>Steam page URL</span><input name="steamUrl" type="url" value="' + value("steamUrl") + '" placeholder="https://store.steampowered.com/..."></label>' +
            '<label class="field"><span>Demo URL</span><input name="demoUrl" type="url" value="' + value("demoUrl") + '" placeholder="https://..."></label>' +
            '<label class="field"><span>Trailer URL</span><input name="trailerUrl" type="url" value="' + value("trailerUrl") + '" placeholder="https://youtube.com/..."></label>' +
            '<label class="field"><span>Press kit URL</span><input name="pressKitUrl" type="url" value="' + value("pressKitUrl") + '" placeholder="https://..."></label>' +
            '</div><div class="campaign-form-error" data-campaign-error></div><div class="modal-footer"><span class="modal-required"><b>*</b> Required fields</span><div class="modal-actions"><button class="button button-ghost" type="button" data-campaign-cancel>Cancel</button><button class="button button-primary" type="submit" data-campaign-submit>' + (campaign ? "Save changes" : "Create campaign") + '</button></div></div></form></section>';
        root.append(modal);
        modal.querySelector('[name="name"]').focus();
    };

    const openCreatorPicker = async () => {
        try {
            const [creatorResponse, detailResponse] = await Promise.all([
                request(CREATOR_API),
                request(API + "/" + encodeURIComponent(state.activeId))
            ]);
            state.creators = Array.isArray(creatorResponse.data) ? creatorResponse.data : [];
            state.detail = detailResponse.data;
            const assigned = new Set(state.detail.creators.map((record) => String(record.creator?._id || "")));
            const available = state.creators.filter((creator) => !assigned.has(String(creator._id)));
            const modal = document.createElement("div");
            modal.className = "modal-backdrop";
            modal.id = "campaignModal";
            modal.innerHTML = '<section class="creator-modal campaign-modal" role="dialog" aria-modal="true" aria-labelledby="addCreatorsTitle"><div class="modal-header"><div><div class="eyebrow">CAMPAIGN NETWORK</div><h2 id="addCreatorsTitle">Add existing creators</h2><p>Select creators from your MarQuest network. Existing records will not be duplicated.</p></div><button class="icon-button" type="button" data-campaign-cancel aria-label="Close dialog">×</button></div>' +
                '<form id="campaignAddCreatorsForm"><div class="creator-pick-list">' +
                (available.length ? available.map((creator) => '<label class="creator-pick"><input type="checkbox" name="creatorIds" value="' + escapeHtml(creator._id) + '"><span><strong>' + escapeHtml(creator.name) + '</strong><small>' + escapeHtml(creator.email || "No email added") + '</small></span></label>').join("") : '<div class="empty-state"><h3>No available creators</h3><p>All creators in your network are already assigned to this campaign. Add more from the Creators page.</p></div>') +
                '</div><div class="campaign-form-error" data-campaign-error></div><div class="modal-footer"><span class="modal-required">' + available.length + ' available creators</span><div class="modal-actions"><button class="button button-ghost" type="button" data-campaign-cancel>Cancel</button><button class="button button-primary" type="submit" ' + (!available.length ? "disabled" : "") + '>Add selected</button></div></div></form></section>';
            root.append(modal);
        } catch (error) {
            notify(error.message, true);
        }
    };

    const refreshDetail = async () => {
        const response = await request(API + "/" + encodeURIComponent(state.activeId));
        state.detail = response.data;
        renderDetail();
    };

    const saveCampaign = async (form) => {
        if (state.saving) return;
        const data = new FormData(form);
        const payload = Object.fromEntries(data.entries());
        payload.name = String(payload.name || "").trim();
        payload.gameName = String(payload.gameName || "").trim();
        if (payload.name.length < 2 || payload.gameName.length < 2) {
            form.querySelector("[data-campaign-error]").textContent = "Campaign and game names must contain at least 2 characters.";
            return;
        }
        if (payload.startDate && payload.endDate && payload.endDate < payload.startDate) {
            form.querySelector("[data-campaign-error]").textContent = "End date must be on or after the start date.";
            return;
        }
        for (const field of ["steamUrl", "demoUrl", "trailerUrl", "pressKitUrl"]) {
            if (payload[field] && !safeUrl(payload[field])) {
                form.querySelector("[data-campaign-error]").textContent = "All links must use a valid HTTP or HTTPS URL.";
                return;
            }
        }
        state.saving = true;
        const button = form.querySelector('[data-campaign-submit]');
        button.disabled = true;
        button.textContent = "Saving...";
        try {
            const id = form.dataset.editId;
            await request(id ? API + "/" + encodeURIComponent(id) : API, {
                method: id ? "PATCH" : "POST",
                body: JSON.stringify(payload)
            });
            document.getElementById("campaignModal")?.remove();
            state.loaded = false;
            state.activeId = null;
            state.detail = null;
            await loadCampaigns();
            notify(id ? "Campaign updated." : "Campaign created.");
        } catch (error) {
            form.querySelector("[data-campaign-error]").textContent = error.message;
        } finally {
            state.saving = false;
            button.disabled = false;
            button.textContent = form.dataset.editId ? "Save changes" : "Create campaign";
        }
    };

    const handleAddCreators = async (form) => {
        const creatorIds = [...form.querySelectorAll('input[name="creatorIds"]:checked')].map((input) => input.value);
        if (!creatorIds.length) {
            form.querySelector("[data-campaign-error]").textContent = "Select at least one creator.";
            return;
        }
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        button.textContent = "Adding...";
        try {
            const response = await request(API + "/" + encodeURIComponent(state.activeId) + "/creators", {
                method: "POST",
                body: JSON.stringify({ creatorIds })
            });
            document.getElementById("campaignModal")?.remove();
            await refreshDetail();
            notify(response.message || "Creators added to campaign.");
        } catch (error) {
            form.querySelector("[data-campaign-error]").textContent = error.message;
            button.disabled = false;
            button.textContent = "Add selected";
        }
    };

    const deleteCampaign = async (id) => {
        const campaign = state.campaigns.find((item) => item._id === id);
        if (!campaign || !window.confirm('Delete "' + campaign.name + '" and its campaign assignments? Creator profiles will remain in your network.')) return;
        try {
            await request(API + "/" + encodeURIComponent(id), { method: "DELETE" });
            state.activeId = null;
            state.detail = null;
            state.loaded = false;
            await loadCampaigns();
            notify("Campaign deleted.");
        } catch (error) {
            notify(error.message, true);
        }
    };

    const openDetail = async (id) => {
        state.activeId = id;
        state.detail = null;
        renderLoading();
        try {
            const response = await request(API + "/" + encodeURIComponent(id));
            state.detail = response.data;
            renderDetail();
        } catch (error) {
            state.activeId = null;
            notify(error.message, true);
            renderList();
        }
    };

    const render = () => {
        if (!state.loaded && !state.loading) {
            loadCampaigns();
            return;
        }
        if (state.loading) return;
        if (state.activeId && state.detail && String(state.detail.campaign._id) === String(state.activeId)) renderDetail();
        else if (!state.activeId) renderList();
    };

    document.addEventListener("click", async (event) => {
        const target = event.target;
        const create = target.closest("[data-campaign-create]");
        if (create) { openCampaignForm(); return; }
        if (target.closest("[data-campaign-cancel]") || target.id === "campaignModal") {
            document.getElementById("campaignModal")?.remove();
            return;
        }
        if (target.closest("[data-campaign-retry]")) { state.loaded = false; loadCampaigns(); return; }
        if (target.closest("[data-campaign-back]")) { state.activeId = null; state.detail = null; renderList(); return; }
        const edit = target.closest("[data-campaign-edit]");
        if (edit) {
            const campaign = state.campaigns.find((item) => item._id === edit.dataset.campaignEdit) ||
                (state.detail?.campaign?._id === edit.dataset.campaignEdit ? state.detail.campaign : null);
            if (campaign) openCampaignForm(campaign);
            else notify("Campaign not found. Refresh and try again.", true);
            return;
        }
        const removeCampaign = target.closest("[data-campaign-delete]");
        if (removeCampaign) { deleteCampaign(removeCampaign.dataset.campaignDelete); return; }
        const open = target.closest("[data-campaign-open]");
        if (open && !target.closest("button")) { openDetail(open.dataset.campaignOpen); return; }
        if (target.closest("[data-campaign-add-creators]")) { openCreatorPicker(); return; }
        const removeCreator = target.closest("[data-campaign-remove]");
        if (removeCreator) {
            if (!window.confirm("Remove this creator from the campaign? Their main creator profile will remain.")) return;
            try {
                await request(API + "/" + encodeURIComponent(state.activeId) + "/creators/" + encodeURIComponent(removeCreator.dataset.campaignRemove), { method: "DELETE" });
                await refreshDetail();
                notify("Creator removed from campaign.");
            } catch (error) { notify(error.message, true); }
            return;
        }
        const saveNotes = target.closest("[data-save-notes]");
        if (saveNotes) {
            const id = saveNotes.dataset.saveNotes;
            const textarea = root.querySelector('[data-outreach-notes="' + CSS.escape(id) + '"]');
            if (!textarea) return;
            saveNotes.disabled = true;
            try {
                await request(API + "/" + encodeURIComponent(state.activeId) + "/creators/" + encodeURIComponent(id), {
                    method: "PATCH", body: JSON.stringify({ notes: textarea.value })
                });
                await refreshDetail();
                notify("Campaign notes saved.");
            } catch (error) { notify(error.message, true); }
            finally { saveNotes.disabled = false; }
        }
    });

    document.addEventListener("submit", (event) => {
        if (event.target.id === "campaignForm") {
            event.preventDefault();
            saveCampaign(event.target);
        }
        if (event.target.id === "campaignAddCreatorsForm") {
            event.preventDefault();
            handleAddCreators(event.target);
        }
    });

    document.addEventListener("change", async (event) => {
        if (event.target.id === "campaignStatusFilter") {
            state.status = event.target.value;
            renderList();
        }
        if (event.target.matches("[data-outreach-status]")) {
            const select = event.target;
            const outreachId = select.dataset.outreachStatus;
            select.disabled = true;
            try {
                await request(API + "/" + encodeURIComponent(state.activeId) + "/creators/" + encodeURIComponent(outreachId), {
                    method: "PATCH", body: JSON.stringify({ status: select.value })
                });
                await refreshDetail();
                notify("Campaign outreach status updated.");
            } catch (error) {
                notify(error.message, true);
                await refreshDetail();
            }
        }
    });

    document.addEventListener("input", (event) => {
        if (event.target.id === "campaignSearch") {
            const cursor = event.target.selectionStart;
            state.search = event.target.value;
            renderList();
            const input = document.getElementById("campaignSearch");
            input?.focus();
            input?.setSelectionRange(cursor, cursor);
        }
    });

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") document.getElementById("campaignModal")?.remove();
        if ((event.key === "Enter" || event.key === " ") && event.target.matches("[data-campaign-open]")) {
            event.preventDefault();
            openDetail(event.target.dataset.campaignOpen);
        }
    });

    window.campaignsUI = { render, reload: loadCampaigns };
})();