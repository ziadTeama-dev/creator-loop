import { escapeHtml, showToast } from "./js/shared/ui.js";

(() => {
    const root = document.getElementById("pageContent");
    const heading = document.getElementById("pageHeading");
    const API = "/api/follow-ups";
    const CAMPAIGN_API = "/api/campaigns";

    const state = {
        items: [],
        campaigns: [],
        campaignsLoaded: false,
        stats: { total: 0, overdue: 0, today: 0, upcoming: 0 },
        pagination: { page: 1, limit: 25, total: 0, pages: 0 },
        bucket: "all",
        campaignId: "",
        search: "",
        loading: false,
        generation: 0
    };

    const notify = (message, error = false) =>
        showToast(message, error ? "error" : "success");
    const request = (url, options = {}) => window.marquestRequest(url, options);
    const isCurrentPage = () =>
        document.querySelector('[data-nav="follow-ups"]')?.classList.contains("is-active") === true;

    const getLocalDayBounds = () => {
        const now = new Date();
        const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const dayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
        return { dayStart: dayStart.toISOString(), dayEnd: dayEnd.toISOString() };
    };

    const toDateTimeLocal = (value) => {
        if (!value) return "";
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return "";
        const pad = (part) => String(part).padStart(2, "0");
        return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) +
            "T" + pad(date.getHours()) + ":" + pad(date.getMinutes());
    };

    const formatDateTime = (value) => {
        if (!value) return "No date";
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return "Invalid date";
        return new Intl.DateTimeFormat(undefined, {
            month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit"
        }).format(date);
    };

    const getDueLabel = (value, dayStart, dayEnd) => {
        const date = new Date(value);
        const start = new Date(dayStart);
        const end = new Date(dayEnd);
        if (date < start) return { label: "Overdue", className: "overdue" };
        if (date < end) return { label: "Due today", className: "today" };
        return { label: "Upcoming", className: "upcoming" };
    };

    const renderStats = () => {
        const cards = [
            ["Overdue", state.stats.overdue, "overdue"],
            ["Due today", state.stats.today, "today"],
            ["Upcoming", state.stats.upcoming, "upcoming"],
            ["Scheduled", state.stats.total, "total"]
        ];
        return '<section class="followup-stats-grid">' + cards.map(([label, value, type]) =>
            '<article class="followup-stat followup-stat-' + type + '"><span>' + label +
            '</span><strong>' + Number(value || 0) + '</strong></article>'
        ).join("") + '</section>';
    };

    const renderCampaignOptions = () => '<option value="">All campaigns</option>' +
        state.campaigns.map((campaign) =>
            '<option value="' + escapeHtml(campaign._id) + '"' +
            (String(state.campaignId) === String(campaign._id) ? " selected" : "") + '>' +
            escapeHtml(campaign.name) + ' · ' + escapeHtml(campaign.gameName) + '</option>'
        ).join("");

    const renderRows = () => {
        const bounds = getLocalDayBounds();
        if (!state.items.length) {
            return '<tr><td colspan="5"><div class="followup-empty"><div class="followup-empty-mark">↗</div><h3>No follow-ups in this view</h3><p>Schedule a date for a contacted creator from Campaign Details, then it will appear here.</p><button class="button button-ghost" type="button" data-nav="campaigns">Open campaigns</button></div></td></tr>';
        }

        return state.items.map((item) => {
            const creator = item.creator || {};
            const campaign = item.campaign || {};
            const due = getDueLabel(item.nextFollowUpAt, bounds.dayStart, bounds.dayEnd);
            const outreachId = escapeHtml(item._id);
            return '<tr>' +
                '<td><div class="followup-person"><strong>' + escapeHtml(creator.name || "Unknown creator") + '</strong><span>' + escapeHtml(creator.email || "No email") + '</span></div></td>' +
                '<td><div class="followup-campaign"><strong>' + escapeHtml(campaign.name || "Unknown campaign") + '</strong><span>' + escapeHtml(campaign.gameName || "") + '</span></div></td>' +
                '<td><span class="followup-status status-' + escapeHtml(item.status) + '">' + (item.status === "replied" ? "Replied" : "Contacted") + '</span><span class="followup-due ' + due.className + '">' + due.label + '</span></td>' +
                '<td><div class="followup-date-editor"><input type="datetime-local" data-followup-date="' + outreachId + '" value="' + toDateTimeLocal(item.nextFollowUpAt) + '"><small>' + formatDateTime(item.nextFollowUpAt) + '</small></div></td>' +
                '<td><div class="followup-actions"><button class="button button-ghost button-small" type="button" data-followup-save="' + outreachId + '">Reschedule</button><button class="button button-primary button-small" type="button" data-followup-done="' + outreachId + '">Mark done</button></div></td>' +
            '</tr>';
        }).join("");
    };

    const render = () => {
        heading.textContent = "Follow-ups";
        const bucketLabels = [
            ["all", "All"], ["overdue", "Overdue"], ["today", "Today"], ["upcoming", "Upcoming"]
        ];
        const { page, pages, total } = state.pagination;
        root.innerHTML =
            '<section class="page-heading-row"><div class="page-heading-copy"><div class="eyebrow">CREATOR OPERATIONS</div><h1>Follow-ups<span style="color:var(--accent)">.</span></h1><p>Keep every creator conversation moving, one next step at a time.</p></div></section>' +
            renderStats() +
            '<section class="followup-toolbar"><div class="followup-buckets">' +
            bucketLabels.map(([value, label]) =>
                '<button type="button" class="followup-bucket' + (state.bucket === value ? " is-active" : "") +
                '" data-followup-bucket="' + value + '">' + label + '</button>'
            ).join("") +
            '</div><form class="followup-filters" id="followupFilterForm">' +
            '<input id="followupSearch" name="q" type="search" placeholder="Search creator or campaign..." value="' + escapeHtml(state.search) + '">' +
            '<select id="followupCampaignFilter" aria-label="Filter by campaign">' + renderCampaignOptions() + '</select>' +
            '<button class="button button-primary button-small" type="submit">Apply filters</button></form></section>' +
            '<section class="panel followup-panel"><div class="panel-header"><div><h2 class="panel-title">Scheduled outreach</h2><p class="panel-subtitle">' + Number(total) + ' matching follow-up(s)</p></div><span class="followup-page-label">Page ' + page + ' of ' + (pages || 1) + '</span></div>' +
            '<div class="table-scroll"><table class="creators-table followup-table"><thead><tr><th>Creator</th><th>Campaign</th><th>Outreach</th><th>Next follow-up</th><th>Actions</th></tr></thead><tbody>' + renderRows() + '</tbody></table></div>' +
            '<div class="followup-pagination"><span>Showing ' + (total ? ((page - 1) * state.pagination.limit + 1) : 0) + '–' + Math.min(page * state.pagination.limit, total) + ' of ' + total + '</span><div><button class="button button-ghost button-small" type="button" data-followup-page="' + Math.max(1, page - 1) + '"' + (page <= 1 ? " disabled" : "") + '>Previous</button><button class="button button-ghost button-small" type="button" data-followup-page="' + Math.min(pages || 1, page + 1) + '"' + (page >= pages ? " disabled" : "") + '>Next</button></div></div></section>';
    };

    const load = async () => {
        const generation = ++state.generation;
        const bounds = getLocalDayBounds();
        const params = new URLSearchParams({
            bucket: state.bucket, page: String(state.pagination.page), limit: String(state.pagination.limit),
            dayStart: bounds.dayStart, dayEnd: bounds.dayEnd
        });
        if (state.search) params.set("q", state.search);
        if (state.campaignId) params.set("campaignId", state.campaignId);

        state.loading = true;
        if (isCurrentPage()) {
            heading.textContent = "Follow-ups";
            root.innerHTML = '<div class="page-loading"><span class="loading-spinner"></span><span>Loading scheduled follow-ups...</span></div>';
        }

        try {
            const pending = [request(API + "?" + params.toString())];
            if (!state.campaignsLoaded) pending.push(request(CAMPAIGN_API));
            const responses = await Promise.all(pending);
            if (generation !== state.generation || !isCurrentPage()) return;

            const result = responses[0].data || {};
            state.items = Array.isArray(result.items) ? result.items : [];
            state.stats = result.stats || { total: 0, overdue: 0, today: 0, upcoming: 0 };
            state.pagination = result.pagination || state.pagination;
            if (responses[1]) {
                state.campaigns = Array.isArray(responses[1].data) ? responses[1].data : [];
                state.campaignsLoaded = true;
            }
            render();
        } catch (error) {
            if (generation !== state.generation || !isCurrentPage()) return;
            root.innerHTML = '<section class="panel followup-error"><h3>Could not load follow-ups</h3><p>' +
                escapeHtml(error.message) + '</p><button class="button button-primary" type="button" data-followup-retry>Try again</button></section>';
            notify(error.message, true);
        } finally {
            if (generation === state.generation) state.loading = false;
        }
    };

    const updateAssignment = async (item, nextFollowUpAt, successMessage, actionButton) => {
        if (actionButton) actionButton.disabled = true;
        try {
            await request(
                "/api/campaigns/" + encodeURIComponent(item.campaign._id) + "/creators/" + encodeURIComponent(item._id),
                { method: "PATCH", body: JSON.stringify({ nextFollowUpAt }) }
            );
            notify(successMessage);
            await load();
        } catch (error) {
            notify(error.message, true);
            if (actionButton) actionButton.disabled = false;
        }
    };

    document.addEventListener("click", (event) => {
        const target = event.target;
        const bucket = target.closest("[data-followup-bucket]");
        if (bucket) {
            state.bucket = bucket.dataset.followupBucket;
            state.pagination.page = 1;
            load();
            return;
        }

        const pageButton = target.closest("[data-followup-page]");
        if (pageButton) {
            state.pagination.page = Number(pageButton.dataset.followupPage);
            load();
            return;
        }

        if (target.closest("[data-followup-retry]")) {
            load();
            return;
        }

        const save = target.closest("[data-followup-save]");
        const done = target.closest("[data-followup-done]");
        if (save || done) {
            const id = save ? save.dataset.followupSave : done.dataset.followupDone;
            const item = state.items.find((entry) => String(entry._id) === String(id));
            if (!item) return;

            if (done) {
                updateAssignment(item, null, "Follow-up marked as done.", done);
                return;
            }

            const input = root.querySelector('[data-followup-date="' + CSS.escape(String(id)) + '"]');
            if (!input) return;
            const date = input.value ? new Date(input.value) : null;
            if (!date || Number.isNaN(date.getTime())) {
                notify("Choose a new date to reschedule this follow-up.", true);
                return;
            }
            updateAssignment(item, date.toISOString(), "Follow-up rescheduled.", save);
        }
    });

    document.addEventListener("change", (event) => {
        if (event.target.id === "followupCampaignFilter") {
            state.campaignId = event.target.value;
            state.pagination.page = 1;
            load();
        }
    });

    document.addEventListener("submit", (event) => {
        if (event.target.id !== "followupFilterForm") return;
        event.preventDefault();
        state.search = document.getElementById("followupSearch")?.value.trim() || "";
        state.pagination.page = 1;
        load();
    });

    window.followUpsUI = {
        render() { if (!state.loading) load(); },
        reset() {
            state.generation += 1;
            state.items = [];
            state.campaigns = [];
            state.campaignsLoaded = false;
            state.stats = { total: 0, overdue: 0, today: 0, upcoming: 0 };
            state.pagination = { page: 1, limit: 25, total: 0, pages: 0 };
            state.bucket = "all";
            state.campaignId = "";
            state.search = "";
            state.loading = false;
        }
    };
})();
