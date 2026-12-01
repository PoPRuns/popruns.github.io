/**
 * All Runs tab: the public list of submissions
 */

// All Submissions Tab
async function loadAllSubmissions() {
    const listEl = $("all-submissions-list");
    if (!supabaseClient || !currentEvent) return;

    try {
        const { data, error } = await supabaseClient
            .from("submissions")
            .select("id, game, category, platform, ratio, estimate_seconds, run_type, co_runners, notes, status, created_at, profiles:user_id (display_name, discord_username, twitch_username, avatar_url)")
            .eq("event_id", currentEvent.id)
            .order("created_at", { ascending: false });

        if (error) throw error;
        allSubmissions = data || [];
        populateAllSubmissionsGameFilter();
        renderAllSubmissions();
    } catch (err) {
        console.error("Error loading all submissions:", err);
        if (listEl) listEl.innerHTML = `<div class="empty-state"><p>Failed to load submissions: ${escapeHTML(err.message)}</p></div>`;
    }
}

function populateAllSubmissionsGameFilter() {
    const gameSelect = $("all-runs-filter-game");
    if (!gameSelect) return;
    const currentVal = gameSelect.value;
    const games = Array.from(new Set(allSubmissions.map(r => r.game).filter(Boolean))).sort();
    gameSelect.innerHTML = '<option value="all">All Games</option>' + games.map(g => `<option value="${escapeHTML(g)}">${escapeHTML(g)}</option>`).join("");
    if (games.includes(currentVal)) gameSelect.value = currentVal;
}

function filterAllSubmissions() {
    renderAllSubmissions();
}

function openRunNote(runId) {
    const run = allSubmissions.find(r => r.id === runId) || allAdminSubmissions.find(r => r.id === runId);
    if (!run) return;
    const { name: runner } = getRunnerDisplayInfo(run.profiles);
    if ($("note-modal-subtitle")) $("note-modal-subtitle").textContent = `${runner} • ${run.game} (${run.category})`;
    if ($("note-modal-content")) $("note-modal-content").textContent = run.notes || "No notes provided.";
    openModal("note-modal");
}

function renderAllSubmissions() {
    const listEl = $("all-submissions-list"), countBadge = $("all-runs-count"), statsEl = $("all-submissions-stats");
    if (!listEl) return;

    const search = $("all-runs-search")?.value.toLowerCase().trim() || "";
    const gameFilter = $("all-runs-filter-game")?.value || "all";
    const statusFilter = $("all-runs-filter-status")?.value || "all";

    const filtered = allSubmissions.filter(run => {
        const runnerName = (run.profiles?.display_name || "Runner").toLowerCase();
        const discordTag = (run.profiles?.discord_username || "").toLowerCase();
        const matchesSearch = !search || runnerName.includes(search) || discordTag.includes(search) ||
            (run.game || "").toLowerCase().includes(search) || (run.category || "").toLowerCase().includes(search) ||
            (run.platform || "").toLowerCase().includes(search) || (run.co_runners || "").toLowerCase().includes(search);
        const matchesGame = gameFilter === "all" || run.game === gameFilter;
        const matchesStatus = statusFilter === "all" || run.status === statusFilter;
        return matchesSearch && matchesGame && matchesStatus;
    });

    if (countBadge) {
        countBadge.textContent = allSubmissions.length;
        countBadge.style.display = allSubmissions.length > 0 ? "inline-block" : "none";
    }

    if (statsEl) {
        const uniqueRunners = new Set(allSubmissions.map(r => r.profiles?.display_name).filter(Boolean)).size;
        const acceptedCount = allSubmissions.filter(r => r.status === "accepted").length;
        statsEl.innerHTML = `
            <span><i class="fa fa-layer-group"></i> Total: <strong>${allSubmissions.length}</strong></span>
            <span>&bull;</span>
            <span><i class="fa fa-users"></i> Runners: <strong>${uniqueRunners}</strong></span>
            ${acceptedCount > 0 ? `<span>&bull;</span><span><i class="fa fa-check-circle" style="color: #2ecc71;"></i> Accepted: <strong>${acceptedCount}</strong></span>` : ""}
            ${filtered.length !== allSubmissions.length ? `<span>&bull;</span><span style="color: var(--accent-blue);"><i class="fa fa-filter"></i> Matching Filters: <strong>${filtered.length}</strong></span>` : ""}
        `;
    }

    if (!filtered.length) {
        listEl.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon"><i class="fa fa-inbox"></i></div>
                <p>${allSubmissions.length === 0 ? "No runs have been submitted yet." : "No submissions match your search/filter criteria."}</p>
            </div>`;
        return;
    }

    listEl.innerHTML = `
        <div class="all-submissions-table-wrap">
            <table class="all-submissions-table">
                <thead>
                    <tr>
                        <th class="col-runner">Runner</th>
                        <th class="col-game">Game</th>
                        <th class="col-category">Category</th>
                        <th class="col-platform">Platform</th>
                        <th class="col-ratio">Ratio</th>
                        <th class="col-estimate">Estimate</th>
                        <th class="col-format">Format</th>
                        <th class="col-status">Status</th>
                        <th class="col-notes">Notes</th>
                    </tr>
                </thead>
                <tbody>
                    ${filtered.map(run => {
                        const { name: runner, avatar, tooltip: runnerTooltip } = getRunnerDisplayInfo(run.profiles);
                        const hasNotes = Boolean(run.notes && run.notes.trim().length > 0);
                        return `
                            <tr>
                                <td class="col-runner">
                                    <div class="runner-cell" title="${escapeHTML(runnerTooltip)}">
                                        <img src="${escapeHTML(avatar)}" alt="${escapeHTML(runner)}" class="runner-avatar" onerror="this.src='/static/images/popruns_logo.webp'">
                                        <span>${escapeHTML(runner)}</span>
                                    </div>
                                </td>
                                <td class="col-game">${escapeHTML(run.game)}</td>
                                <td class="col-category">${escapeHTML(run.category)}</td>
                                <td class="col-platform">${escapeHTML(run.platform)}</td>
                                <td class="col-ratio">${escapeHTML(run.ratio || "16:9")}</td>
                                <td class="col-estimate">${formatSecondsToTime(run.estimate_seconds)}</td>
                                <td class="col-format">
                                    <span style="font-size: 0.85rem; font-weight: 600;">${escapeHTML(formatRunType(run.run_type))}</span>
                                    ${run.co_runners ? `<div style="font-size: 0.78rem; color: var(--text-muted);"><i class="fa fa-users"></i> ${escapeHTML(run.co_runners)}</div>` : ""}
                                </td>
                                <td class="col-status">${renderStatusBadge(run.status)}</td>
                                <td class="col-notes">
                                    ${hasNotes 
                                        ? `<button type="button" class="notes-tooltip-icon" onclick="openRunNote(${run.id})" title="Click to view notes"><i class="fa fa-comment-dots"></i></button>`
                                        : '<span style="color: rgba(255,255,255,0.2);">&mdash;</span>'
                                    }
                                </td>
                            </tr>
                        `;
                    }).join("")}
                </tbody>
            </table>
        </div>
    `;
}
