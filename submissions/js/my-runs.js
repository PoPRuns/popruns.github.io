/**
 * My Runs tab: listing, editing and deleting your own runs
 */

function canModifySubmissions() { return Boolean(currentEvent?.submissions_open || currentProfile?.is_admin); }

function checkSubmissionsEditable(action = "modify") {
    if (!canModifySubmissions()) {
        showToast(`Submissions are closed. Cannot ${action} submissions.`, "error");
        return false;
    }
    return true;
}

async function refreshAllSubmissionsViews() {
    await loadMySubmissions();
    await loadAllSubmissions();
    if (currentProfile?.is_admin) await loadAdminSubmissions();
}

async function loadMySubmissions() {
    if (!supabaseClient || !currentUser || !currentEvent) return;
    try {
        const { data, error } = await supabaseClient.from("submissions").select(SUBMISSION_COLUMNS).eq("event_id", currentEvent.id).eq("user_id", currentUser.id).order("created_at", { ascending: false });
        if (error && handleAuthFailure(error)) return;
        if (error) throw error;
        userSubmissions = data || [];
        renderMySubmissions();
    } catch (err) {
        console.error("Error loading submissions:", err);
    }
}

function renderMySubmissions() {
    const listEl = $("my-submissions-list"), countBadge = $("my-runs-count");
    if (!listEl) return;
    if (countBadge) { countBadge.textContent = userSubmissions.length; countBadge.style.display = userSubmissions.length ? "inline-block" : "none"; }

    if (!userSubmissions.length) {
        listEl.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon"><i class="fa fa-inbox"></i></div>
                <p>You haven't submitted any runs yet.</p>
                ${currentEvent?.submissions_open ? '<button class="btn btn-primary btn-sm" onclick="switchTab(\'submit\')" style="margin-top: 1rem;">Submit a Run</button>' : ''}
            </div>`;
        return;
    }

    const isLocked = !canModifySubmissions();
    listEl.innerHTML = userSubmissions.map(run => `
        <div class="submission-card">
            <div class="submission-header">
                <div>
                    <div class="submission-game">${escapeHTML(run.game)}</div>
                    <div class="submission-category">${escapeHTML(run.category)} &bull; ${escapeHTML(run.platform)}</div>
                </div>
                <div>${renderStatusBadge(run.status)}</div>
            </div>
            <div class="submission-details">
                <span><i class="fa fa-tv"></i> Ratio: <strong>${escapeHTML(run.ratio || "16:9")}</strong></span>
                <span><i class="fa fa-stopwatch"></i> Estimate: <strong>${formatSecondsToTime(run.estimate_seconds)}</strong></span>
                <span><i class="fa fa-gamepad"></i> Format: <strong>${escapeHTML(formatRunType(run.run_type))}</strong></span>
                ${run.co_runners ? `<span><i class="fa fa-users"></i> Co-runners: <strong>${escapeHTML(run.co_runners)}</strong></span>` : ""}
                <span><i class="fa fa-video"></i> ${renderVideoLink(run.video_url)}</span>
            </div>
            ${run.notes ? `<div class="submission-notes"><i class="fa fa-sticky-note"></i> ${escapeHTML(run.notes)}</div>` : ""}
            <div class="submission-actions">
                ${isLocked
                    ? '<span style="color: var(--text-muted); font-size: 0.85rem; display: flex; align-items: center; gap: 0.4rem;"><i class="fa fa-lock"></i> Locked for review (submissions closed)</span>'
                    : `<button class="btn btn-secondary btn-sm" onclick="openEditSubmissionModal(${run.id})"><i class="fa fa-edit"></i> Edit</button>
                       <button class="btn btn-danger btn-sm" onclick="deleteSubmission(${run.id})"><i class="fa fa-trash"></i> Delete</button>`
                }
            </div>
        </div>
    `).join("");
}

function openEditSubmissionModal(runId) {
    if (!checkSubmissionsEditable("edit")) return;
    const run = userSubmissions.find(r => r.id === runId) || allAdminSubmissions.find(r => r.id === runId);
    if (!run) return;

    if ($("edit-run-id")) $("edit-run-id").value = run.id;
    if ($("edit-run-game")) $("edit-run-game").value = run.game;
    if ($("edit-run-category")) $("edit-run-category").value = run.category;
    if ($("edit-run-platform")) $("edit-run-platform").value = run.platform;

    const { width, height } = parseRatioString(run.ratio);
    if ($("edit-run-ratio-width")) $("edit-run-ratio-width").value = width;
    if ($("edit-run-ratio-height")) $("edit-run-ratio-height").value = height;
    if ($("edit-run-estimate")) $("edit-run-estimate").value = formatSecondsToTime(run.estimate_seconds);

    if ($("edit-run-type")) { $("edit-run-type").value = run.run_type || "solo"; handleEditRunTypeChange(); }
    if ($("edit-co-runners-group")) $("edit-co-runners-group").style.display = isMultiRunnerType(run.run_type) ? "block" : "none";
    if ($("edit-run-co-runners")) $("edit-run-co-runners").value = run.co_runners || "";
    if ($("edit-run-video")) $("edit-run-video").value = run.video_url || "";
    if ($("edit-run-notes")) $("edit-run-notes").value = run.notes || "";

    openModal("edit-submission-modal");
}

async function handleRunUpdate(e) {
    e.preventDefault();
    if (!supabaseClient || !checkSubmissionsEditable("modify")) return;

    const id = parseInt($("edit-run-id")?.value, 10);
    const data = getRunFormData("edit-run");
    if (!data) return;

    try {
        const { error } = await supabaseClient.from("submissions").update({ ...data, updated_at: new Date().toISOString() }).eq("id", id);
        if (error) throw error;
        showToast("Run updated successfully!", "success");
        closeModal("edit-submission-modal");
        await refreshAllSubmissionsViews();
    } catch (err) {
        showToast("Failed to update run: " + err.message, "error");
    }
}

async function deleteSubmission(runId) {
    if (!checkSubmissionsEditable("delete") || !confirm("Are you sure you want to delete this submission?") || !supabaseClient) return;
    try {
        const { error } = await supabaseClient.from("submissions").delete().eq("id", runId);
        if (error) throw error;
        showToast("Submission deleted.", "success");
        await refreshAllSubmissionsViews();
    } catch (err) {
        showToast("Failed to delete: " + err.message, "error");
    }
}
