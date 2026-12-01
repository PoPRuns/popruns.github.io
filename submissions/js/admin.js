/**
 * Organizer dashboard and exports
 */

// Organizer / Admin Dashboard
async function loadAdminSubmissions() {
    if (!supabaseClient || !currentProfile?.is_admin || !currentEvent) return;
    try {
        const { data, error } = await supabaseClient
            .from("submissions")
            .select(`${SUBMISSION_COLUMNS}, profiles:user_id (display_name, discord_username, twitch_username, avatar_url)`)
            .eq("event_id", currentEvent.id)
            .order("created_at", { ascending: false });

        if (error) throw error;
        allAdminSubmissions = data || [];
        updateAdminStats();
        filterAdminSubmissions();
    } catch (err) {
        console.error("Admin submissions load error:", err);
    }
}

function updateAdminStats() {
    const counts = { total: allAdminSubmissions.length, accepted: 0, backup: 0, rejected: 0 };
    allAdminSubmissions.forEach(s => { if (counts[s.status] !== undefined) counts[s.status]++; });
    if ($("stat-total")) $("stat-total").textContent = counts.total;
    if ($("stat-accepted")) $("stat-accepted").textContent = counts.accepted;
    if ($("stat-backup")) $("stat-backup").textContent = counts.backup;
    if ($("stat-rejected")) $("stat-rejected").textContent = counts.rejected;
}

function filterAdminSubmissions() {
    const q = $("admin-search")?.value.toLowerCase().trim() || "";
    const status = $("admin-filter-status")?.value || "all";

    const filtered = allAdminSubmissions.filter(run => {
        const matchQuery = !q || run.game.toLowerCase().includes(q) || run.category.toLowerCase().includes(q) || (run.profiles?.display_name || "").toLowerCase().includes(q);
        const matchStatus = status === "all" || run.status === status;
        return matchQuery && matchStatus;
    });

    renderAdminSubmissions(filtered);
}

function renderAdminSubmissions(runs) {
    const listEl = $("admin-submissions-list");
    if (!listEl) return;
    if (!runs.length) { listEl.innerHTML = '<div class="empty-state">No matching submissions found.</div>'; return; }

    listEl.innerHTML = runs.map(run => {
        const { name: runner, discord: runnerDiscord } = getRunnerDisplayInfo(run.profiles);
        return `
            <div class="submission-card">
                <div class="submission-header">
                    <div>
                        <div class="submission-game">${escapeHTML(run.game)}</div>
                        <div class="submission-category">${escapeHTML(run.category)} &bull; ${escapeHTML(run.platform)}</div>
                    </div>
                    ${renderStatusBadge(run.status)}
                </div>
                <div class="submission-details">
                    <span><i class="fa fa-user"></i> Runner: <strong>${escapeHTML(runner)}</strong> (${escapeHTML(runnerDiscord || "No Discord")})</span>
                    <span><i class="fa fa-tv"></i> Ratio: <strong>${escapeHTML(run.ratio || "16:9")}</strong></span>
                    <span><i class="fa fa-stopwatch"></i> Estimate: <strong>${formatSecondsToTime(run.estimate_seconds)}</strong></span>
                    <span><i class="fa fa-gamepad"></i> Type: <strong>${escapeHTML(formatRunType(run.run_type))}</strong></span>
                    ${run.co_runners ? `<span><i class="fa fa-users"></i> Co-runners: <strong>${escapeHTML(run.co_runners)}</strong></span>` : ""}
                    <span><i class="fa fa-video"></i> ${renderVideoLink(run.video_url)}</span>
                </div>
                ${run.notes ? `<div class="submission-notes"><i class="fa fa-sticky-note"></i> <strong>Runner Notes:</strong> ${escapeHTML(run.notes)}</div>` : ""}
                <div class="submission-actions">
                    <button class="btn btn-success btn-sm" onclick="setRunStatus(${run.id}, 'accepted')"><i class="fa fa-check"></i> Accept</button>
                    <button class="btn btn-secondary btn-sm" style="color: #c39bd3;" onclick="setRunStatus(${run.id}, 'backup')"><i class="fa fa-shield-alt"></i> Backup</button>
                    <button class="btn btn-danger btn-sm" onclick="setRunStatus(${run.id}, 'rejected')"><i class="fa fa-times"></i> Reject</button>
                    <button class="btn btn-secondary btn-sm" onclick="setRunStatus(${run.id}, 'submitted')"><i class="fa fa-undo"></i> Reset</button>
                </div>
            </div>
        `;
    }).join("");
}

async function setRunStatus(runId, newStatus) {
    if (!supabaseClient) return;
    try {
        const { error } = await supabaseClient.from("submissions").update({ status: newStatus, updated_at: new Date().toISOString() }).eq("id", runId);
        if (error) throw error;
        showToast(`Status updated to ${newStatus.toUpperCase()}`, "success");
        await loadAdminSubmissions();
        await loadAllSubmissions();
    } catch (err) {
        showToast("Failed to update status: " + err.message, "error");
    }
}

// Exports
function downloadFile(filename, text, mimeType) {
    const blob = new Blob([text], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`Exported ${filename}`, "success");
}

function exportHoraro() {
    const accepted = allAdminSubmissions.filter(r => r.status === "accepted");
    if (!accepted.length) return showToast("No accepted runs to export.", "info");

    const horaroData = {
        ticker: currentEvent?.title || "PoPRuns Marathon",
        columns: ["Game", "Category", "Platform", "Runner", "Estimate"],
        items: accepted.map(r => ({
            length: formatSecondsToHoraro(r.estimate_seconds),
            data: [r.game, r.category, r.platform, r.profiles?.display_name || "Runner", formatSecondsToTime(r.estimate_seconds)]
        }))
    };
    downloadFile("horaro-schedule.json", JSON.stringify(horaroData, null, 2), "application/json");
}

function exportCSV() {
    if (!allAdminSubmissions.length) return showToast("No submissions to export.", "info");

    const headers = ["ID", "Game", "Category", "Platform", "Estimate", "Runner", "Discord", "Status", "Video URL", "Type", "Notes"];
    const rows = allAdminSubmissions.map(r => [
        r.id, r.game, r.category, r.platform,
        formatSecondsToTime(r.estimate_seconds), r.profiles?.display_name, r.profiles?.discord_username,
        r.status, r.video_url, r.run_type, r.notes
    ].map(toCsvCell).join(","));

    downloadFile("popruns-submissions.csv", [headers.join(","), ...rows].join("\n"), "text/csv");
}

// Quotes a cell, and prefixes values that a spreadsheet would otherwise run as a formula
function toCsvCell(value) {
    let text = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
}

function exportJSON() {
    downloadFile("popruns-submissions.json", JSON.stringify(allAdminSubmissions, null, 2), "application/json");
}
