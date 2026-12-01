/**
 * Submit tab: game picker, form helpers and sending a run
 */

// Game Selection UI
function populateGameDropdown() {
    const grid = $("mainline-games-grid");
    if (grid && CONFIG.MAINLINE_GAMES) {
        grid.innerHTML = CONFIG.MAINLINE_GAMES.map(game => `
            <div class="game-card" data-game-id="${game.id}" onclick="selectMainlineGame('${game.id}')" title="${escapeHTML(game.name)}">
                <div class="game-card-bg" style="background-image: url('${game.bg}');"></div>
                <div class="game-card-overlay" style="background-image: url('${game.logo}');"></div>
                <div class="game-card-title">${escapeHTML(game.shortTitle || game.name)}</div>
                <div class="game-card-check"><i class="fa fa-check"></i></div>
            </div>
        `).join("");
    }

    if ($("run-spinoff-select") && CONFIG.SPINOFF_GAMES) {
        $("run-spinoff-select").innerHTML = '<option value="">--</option>' +
            CONFIG.SPINOFF_GAMES.map(g => `<option value="${escapeHTML(g.name)}">${escapeHTML(g.name)}</option>`).join("");
    }
}

function selectMainlineGame(gameId) {
    const game = CONFIG.MAINLINE_GAMES?.find(g => g.id === gameId);
    if (!game) return;
    if ($("run-spinoff-select")) $("run-spinoff-select").value = "";
    if ($("run-game")) $("run-game").value = game.name;
    $$(".game-card").forEach(c => c.classList.toggle("selected", c.dataset.gameId === gameId));
    if ($("selected-game-badge")) $("selected-game-badge").innerHTML = '<i class="fa fa-check"></i> Game Selected';
    if ($("selected-game-banner") && $("selected-game-display-title")) {
        $("selected-game-display-title").textContent = game.name;
        $("selected-game-banner").style.display = "block";
    }
    if ($("run-category")) $("run-category").value = "";
    handleGameChange();
}

function handleSpinoffChange(gameName) {
    $$(".game-card").forEach(c => c.classList.remove("selected"));
    if ($("run-game")) $("run-game").value = gameName || "";
    if ($("selected-game-badge")) $("selected-game-badge").innerHTML = gameName ? '<i class="fa fa-check"></i> Game Selected' : '<i class="fa fa-hand-point-down"></i> Please pick a game below';
    if ($("selected-game-banner")) {
        $("selected-game-banner").style.display = gameName ? "block" : "none";
        if ($("selected-game-display-title")) $("selected-game-display-title").textContent = gameName || "";
    }
    if ($("run-category")) $("run-category").value = "";
    handleGameChange();
}

function clearSelectedGame() {
    if ($("run-game")) $("run-game").value = "";
    $$(".game-card").forEach(c => c.classList.remove("selected"));
    if ($("run-spinoff-select")) $("run-spinoff-select").value = "";
    if ($("selected-game-badge")) $("selected-game-badge").innerHTML = '<i class="fa fa-hand-point-down"></i> Please pick a game below';
    if ($("selected-game-banner")) $("selected-game-banner").style.display = "none";
    if ($("run-category")) $("run-category").value = "";
    handleGameChange();
}

function applyCategoryChip(cat) {
    const input = $("run-category");
    if (!input) return;
    input.value = cat;
    input.focus();
    if ($("category-chips-wrap")) $("category-chips-wrap").style.display = "none";
    if ($("toggle-presets-btn")) {
        $("toggle-presets-btn").style.display = "inline-flex";
        $("toggle-presets-btn").innerHTML = '<i class="fa fa-lightbulb"></i> Show presets';
    }
}

function handleCategoryInput() {
    const input = $("run-category"), chipsWrap = $("category-chips-wrap"), toggleBtn = $("toggle-presets-btn"), chipsContainer = $("category-chips");
    if (!input || !chipsWrap || !toggleBtn || !chipsContainer || !chipsContainer.children.length) return;
    const hasText = input.value.trim().length > 0;
    chipsWrap.style.display = hasText ? "none" : "flex";
    toggleBtn.style.display = hasText ? "inline-flex" : "none";
    if (hasText) toggleBtn.innerHTML = '<i class="fa fa-lightbulb"></i> Show presets';
}

function toggleCategoryPresets() {
    const chipsWrap = $("category-chips-wrap"), toggleBtn = $("toggle-presets-btn");
    if (!chipsWrap || !toggleBtn) return;
    const isHidden = chipsWrap.style.display === "none";
    chipsWrap.style.display = isHidden ? "flex" : "none";
    toggleBtn.innerHTML = isHidden ? '<i class="fa fa-chevron-up"></i> Hide presets' : '<i class="fa fa-lightbulb"></i> Show presets';
}

function getGameDefinition(name) {
    return CONFIG.GAMES?.find(g => g.name === name || (g.platformGameNames && Object.values(g.platformGameNames).includes(name)));
}

function getResolvedGameName(gameDef, platform) {
    return (gameDef?.platformGameNames && platform && gameDef.platformGameNames[platform]) || gameDef?.name || "";
}

function handlePlatformChange() {
    const platformSelect = $("run-platform"), customWrap = $("custom-platform-wrap"), customInput = $("run-platform-custom");
    const hiddenGameInput = $("run-game"), bannerTitle = $("selected-game-display-title");
    if (!platformSelect || !customWrap) return;

    const isOther = platformSelect.value === "Other";
    customWrap.style.display = isOther ? "block" : "none";
    if (customInput) { customInput.required = isOther; if (isOther) customInput.focus(); }

    if (hiddenGameInput?.value) {
        const gameDef = getGameDefinition(hiddenGameInput.value);
        if (gameDef) {
            const resolvedName = getResolvedGameName(gameDef, platformSelect.value);
            hiddenGameInput.value = resolvedName;
            if (bannerTitle) {
                bannerTitle.innerHTML = resolvedName !== gameDef.name
                    ? `${escapeHTML(resolvedName)} <span class="platform-alias-note" style="font-size: 0.8rem; font-weight: normal; color: var(--gold); margin-left: 0.5rem;"><i class="fa fa-info-circle"></i> ${escapeHTML(platformSelect.value)} title</span>`
                    : escapeHTML(resolvedName);
            }
        }
    }
}

function handleGameChange() {
    const gameName = $("run-game")?.value || "";
    const isCustom = gameName.startsWith("Other");
    if ($("custom-game-group")) $("custom-game-group").style.display = isCustom ? "block" : "none";
    if ($("run-game-custom")) $("run-game-custom").required = isCustom;

    const matched = getGameDefinition(gameName);
    const platformSelect = $("run-platform"), chipsWrap = $("category-chips-wrap"), chipsContainer = $("category-chips"), toggleBtn = $("toggle-presets-btn");

    if (matched) {
        if (chipsWrap && chipsContainer) {
            if (matched.categories?.length) {
                chipsContainer.innerHTML = matched.categories.map(cat => `
                    <button type="button" class="category-chip" onclick="applyCategoryChip('${escapeHTML(cat).replace(/'/g, "\\'")}')" title="Use preset '${escapeHTML(cat)}'">${escapeHTML(cat)}</button>
                `).join("");
                const isCatEmpty = !$("run-category")?.value.trim().length;
                chipsWrap.style.display = isCatEmpty ? "flex" : "none";
                if (toggleBtn) { toggleBtn.style.display = isCatEmpty ? "none" : "inline-flex"; toggleBtn.innerHTML = '<i class="fa fa-lightbulb"></i> Show presets'; }
            } else {
                chipsContainer.innerHTML = "";
                chipsWrap.style.display = "none";
                if (toggleBtn) toggleBtn.style.display = "none";
            }
        }
        if (platformSelect) {
            platformSelect.disabled = false;
            platformSelect.innerHTML = (matched.platforms || []).filter(p => p !== "Other").map(p => `<option value="${escapeHTML(p)}">${escapeHTML(p)}</option>`).join("") + '<option value="Other">Other (Specify...)</option>';
            if (matched.platforms?.length && matched.platforms[0] !== "Other") platformSelect.value = matched.platforms[0];
            handlePlatformChange();
        }
    } else {
        if (platformSelect) { platformSelect.disabled = true; platformSelect.innerHTML = '<option value="" disabled selected>Select a game first...</option>'; }
        if ($("custom-platform-wrap")) $("custom-platform-wrap").style.display = "none";
        if (chipsWrap) chipsWrap.style.display = "none";
        if (toggleBtn) toggleBtn.style.display = "none";
    }
}

// Run Format & Ratio Helpers
function formatRunType(type) {
    const matched = CONFIG.RUN_FORMATS?.find(rf => rf.value.toLowerCase() === String(type || "").toLowerCase());
    return matched?.shortLabel || matched?.label || (type ? type.toUpperCase() : "Solo");
}

function isMultiRunnerType(type) {
    const matched = CONFIG.RUN_FORMATS?.find(rf => rf.value.toLowerCase() === String(type || "").toLowerCase());
    return Boolean(matched?.multiRunner);
}

function updateCoRunnersVisibility(selectId, groupId) {
    if ($(selectId) && $(groupId)) $(groupId).style.display = isMultiRunnerType($(selectId).value) ? "block" : "none";
}

function handleRunTypeChange() { updateCoRunnersVisibility("run-type", "co-runners-group"); }

function handleEditRunTypeChange() { updateCoRunnersVisibility("edit-run-type", "edit-co-runners-group"); }

function formatRatioString(w, h) {
    const sw = String(w || "").trim(), sh = String(h || "").trim();
    if (!sw || !sh) return "16:9";
    return `${sw}${parseInt(sw, 10) > 50 || parseInt(sh, 10) > 50 ? "x" : ":"}${sh}`;
}

function parseRatioString(ratioStr) {
    const p = String(ratioStr || "16:9").split(/[:x×/]/);
    return { width: p[0]?.trim() || "16", height: p[1]?.trim() || "9" };
}

function populateDynamicOptions() {
    if (typeof CONFIG === "undefined") return;

    if (CONFIG.RUN_FORMATS) {
        const opts = CONFIG.RUN_FORMATS.map(rf => `<option value="${escapeHTML(rf.value)}">${escapeHTML(rf.label)}</option>`).join("");
        [$("run-type"), $("edit-run-type")].forEach(sel => { if (sel) { const v = sel.value; sel.innerHTML = opts; if (v) sel.value = v; } });
    }

    if (CONFIG.RATIO_PRESETS) {
        [{ id: "ratio-presets-container", pfx: "run" }, { id: "edit-ratio-presets-container", pfx: "edit-run" }].forEach(({ id, pfx }) => {
            if ($(id)) $(id).innerHTML = CONFIG.RATIO_PRESETS.map(r => `<button type="button" class="ratio-chip" onclick="setRatioPreset('${r.width}', '${r.height}', '${pfx}')">${escapeHTML(r.label)}</button>`).join("");
        });
    }

    if (CONFIG.STATUS_OPTIONS) {
        const statusOpts = CONFIG.STATUS_OPTIONS.map(s => `<option value="${escapeHTML(s.value)}">${escapeHTML(s.label)}</option>`).join("");
        [$("all-runs-filter-status"), $("admin-filter-status")].forEach(sel => { if (sel) { const v = sel.value || "all"; sel.innerHTML = statusOpts; sel.value = v; } });
    }
}

function setRatioPreset(w, h, pfx = "run") {
    if ($(`${pfx}-ratio-width`)) $(`${pfx}-ratio-width`).value = w;
    if ($(`${pfx}-ratio-height`)) $(`${pfx}-ratio-height`).value = h;
}

// Submissions - Form Processing
function getRunFormData(prefix = "run") {
    let game = $(`${prefix}-game`)?.value.trim() || "";
    if (game.startsWith("Other") && $(`${prefix}-game-custom`)) game = $(`${prefix}-game-custom`).value.trim() || game;
    if (!game) { showToast("Please select a game from the grid or spin-offs list.", "error"); return null; }

    const category = $(`${prefix}-category`)?.value.trim() || "";
    if (!category) { showToast("Please enter a category name.", "error"); return null; }

    let platform = $(`${prefix}-platform`)?.value || "";
    if (platform === "Other" && $(`${prefix}-platform-custom`)) platform = $(`${prefix}-platform-custom`).value.trim() || "Other";
    if (!platform) { showToast("Please select a platform.", "error"); return null; }

    const ratio = formatRatioString($(`${prefix}-ratio-width`)?.value, $(`${prefix}-ratio-height`)?.value);
    const estSec = parseTimeToSeconds($(`${prefix}-estimate`)?.value.trim());
    if (!estSec || estSec <= 0 || estSec > MAX_ESTIMATE_SECONDS) { showToast("Please enter a valid estimate in HH:MM:SS format (e.g. 01:25:00), up to 24 hours", "error"); return null; }

    const runType = $(`${prefix}-type`)?.value || "solo";
    const coRunners = isMultiRunnerType(runType) ? ($(`${prefix}-co-runners`)?.value.trim() || "") : "";
    const videoUrl = $(`${prefix}-video`)?.value.trim() || "";
    if (!isHttpUrl(videoUrl)) { showToast("Please provide a video proof link starting with http:// or https://", "error"); return null; }
    const notes = $(`${prefix}-notes`)?.value.trim() || "";

    return { game, category, platform, ratio, estimate_seconds: estSec, run_type: runType, co_runners: coRunners, video_url: videoUrl, notes };
}

async function handleRunSubmit(e) {
    e.preventDefault();
    if (!supabaseClient || !currentUser) return showToast("Please log in to submit a run.", "error");
    if (!checkSubmissionsEditable("submit")) return;

    const data = getRunFormData("run");
    if (!data) return;

    const btn = $("btn-submit-run");
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa fa-spinner fa-spin"></i> Submitting...'; }

    try {
        const { error } = await supabaseClient.from("submissions").insert([{ ...data, event_id: currentEvent.id, user_id: currentUser.id, status: "submitted" }]);
        if (error) throw error;
        showToast("Run submitted successfully!", "success");
        if ($("submission-form")) $("submission-form").reset();
        clearSelectedGame();
        handleRunTypeChange();
        await refreshAllSubmissionsViews();
        switchTab("my-runs");
    } catch (err) {
        showToast("Failed to submit run: " + err.message, "error");
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa fa-check-circle"></i> Submit Run'; }
    }
}
