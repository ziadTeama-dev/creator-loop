import {
    escapeHtml,
    safeExternalUrl,
    showToast
} from "./js/shared/ui.js";
import { createCampaignViews } from "./js/campaigns/views.js";

(() => {
    const root = document.getElementById("pageContent");
    const heading = document.getElementById("pageHeading");
    const API = "/api/campaigns";
    const CREATOR_API = "/api/creators";
    const CAMPAIGN_STATUSES = ["draft", "active", "completed", "archived"];
    const OUTREACH_STATUSES = {
        not_contacted: "Not contacted",
        contacted: "Contacted",
        replied: "Replied"
    };
    // Incremented whenever the authenticated account changes. Late responses
    // from the previous account must never repopulate this in-memory cache.
    let sessionGeneration = 0;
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

    const notify = (message, error = false) =>
        showToast(message, error ? "error" : "success");

    // Campaign operations share the same refresh lock as the dashboard APIs.
    const request = (url, options = {}) => window.marquestRequest(url, options);

    const {
        renderLoading,
        renderError,
        renderList,
        renderDetail,
        openCampaignForm
    } = createCampaignViews({
        state,
        root,
        heading,
        campaignStatuses: CAMPAIGN_STATUSES,
        outreachStatuses: OUTREACH_STATUSES
    });

    const loadCampaigns = async () => {
        const requestGeneration = sessionGeneration;
        state.loading = true;
        renderLoading();
        try {
            const response = await request(API);
            if (requestGeneration !== sessionGeneration) return;
            state.campaigns = Array.isArray(response.data) ? response.data : [];
            state.loaded = true;
            renderList();
        } catch (error) {
            if (requestGeneration !== sessionGeneration) return;
            renderError(error.message);
            notify(error.message, true);
        } finally {
            if (requestGeneration === sessionGeneration) state.loading = false;
        }
    };

    const reset = () => {
        sessionGeneration += 1;
        state.campaigns = [];
        state.creators = [];
        state.loaded = false;
        state.loading = false;
        state.activeId = null;
        state.detail = null;
        state.search = "";
        state.status = "all";
        state.saving = false;
        document.getElementById("campaignModal")?.remove();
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
            if (payload[field] && !safeExternalUrl(payload[field])) {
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
        const requestGeneration = sessionGeneration;
        renderLoading();
        try {
            const response = await request(API + "/" + encodeURIComponent(id));
            if (requestGeneration !== sessionGeneration || String(state.activeId) !== String(id)) return;
            state.detail = response.data;
            renderDetail();
        } catch (error) {
            if (requestGeneration !== sessionGeneration) return;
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
        const saveFollowUp = target.closest("[data-save-follow-up]");
        if (saveFollowUp) {
            const id = saveFollowUp.dataset.saveFollowUp;
            const input = root.querySelector('[data-follow-up-date="' + CSS.escape(id) + '"]');
            if (!input) return;
            const selectedDate = input.value ? new Date(input.value) : null;
            if (input.value && Number.isNaN(selectedDate.getTime())) {
                notify("Choose a valid follow-up date.", true);
                return;
            }

            saveFollowUp.disabled = true;
            try {
                await request(API + "/" + encodeURIComponent(state.activeId) + "/creators/" + encodeURIComponent(id), {
                    method: "PATCH",
                    body: JSON.stringify({ nextFollowUpAt: selectedDate ? selectedDate.toISOString() : null })
                });
                await refreshDetail();
                notify(selectedDate ? "Follow-up scheduled." : "Follow-up cleared.");
            } catch (error) {
                notify(error.message, true);
            } finally {
                saveFollowUp.disabled = false;
            }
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

    window.campaignsUI = { render, reload: loadCampaigns, reset };
})();