/**
 * The active event: header details and whether submissions are open
 */

// Active Event & Hero Meta
async function loadActiveEvent() {
    currentEvent = {
        id: 1, slug: CONFIG.DEFAULT_EVENT_SLUG, title: "Prince of Persia Marathon 2026", description: "Also known as PoPRuns 11",
        submissions_open: true, start_date: "2026-10-16T12:00:00Z", end_date: "2026-10-18T23:59:59Z",
        discord_url: "https://discord.com/invite/0Ss0agDWPoiSvr3E", youtube_url: "https://youtube.com/@PoPRuns", twitch_url: "https://twitch.tv/PoPRuns"
    };

    if (supabaseClient) {
        try {
            const { data } = await supabaseClient.from("events").select("*").eq("slug", CONFIG.DEFAULT_EVENT_SLUG).single();
            if (data) currentEvent = data;
        } catch (err) {
            console.error("Error fetching active event:", err);
        }
    }

    renderHeroMeta();
    updateSubmissionsOpenState();
    loadAllSubmissions();
}

function updateSubmissionsOpenState() {
    if (!currentEvent) return;
    const isOpen = currentEvent.submissions_open, isAdmin = Boolean(currentProfile?.is_admin);
    const submitForm = $("submission-form"), submitBtn = $("btn-submit-run"), submitTabCard = document.querySelector("#tab-submit .content-card");
    let existingSubmitNotice = $("submissions-closed-notice");

    if (!isOpen) {
        if (!existingSubmitNotice && submitTabCard && submitForm) {
            existingSubmitNotice = document.createElement("div");
            existingSubmitNotice.id = "submissions-closed-notice";
            existingSubmitNotice.style.cssText = "background: rgba(231, 76, 60, 0.15); border: 1px solid rgba(231, 76, 60, 0.4); color: #e74c3c; padding: 1rem; border-radius: 8px; margin-bottom: 1.5rem; display: flex; align-items: center; gap: 0.75rem; font-size: 0.95rem;";
            existingSubmitNotice.innerHTML = '<i class="fa fa-lock" style="font-size: 1.4rem;"></i> <div><strong>Submissions are Closed:</strong> Submissions for this marathon are currently closed. New run submissions are no longer accepted.</div>';
            submitTabCard.insertBefore(existingSubmitNotice, submitForm);
        }
        if (submitForm) submitForm.querySelectorAll("input, select, textarea, button[type='submit']").forEach(el => el.disabled = true);
        if (submitBtn) { submitBtn.disabled = true; submitBtn.innerHTML = '<i class="fa fa-lock"></i> Submissions Closed'; }
    } else {
        if (existingSubmitNotice) existingSubmitNotice.remove();
        if (submitForm) submitForm.querySelectorAll("input, select, textarea, button[type='submit']").forEach(el => el.disabled = false);
        if (submitBtn) { submitBtn.disabled = false; submitBtn.innerHTML = '<i class="fa fa-check-circle"></i> Submit Run'; }
    }

    const availContainer = document.querySelector(".availability-container");
    let existingAvailNotice = $("availability-closed-notice");
    const availNotes = $("avail-notes");
    const presetButtons = document.querySelectorAll("#tab-availability .btn-secondary:not([onclick*='resetToDetectedTimezone'])");

    if (!isOpen && !isAdmin) {
        if (!existingAvailNotice && availContainer) {
            existingAvailNotice = document.createElement("div");
            existingAvailNotice.id = "availability-closed-notice";
            existingAvailNotice.style.cssText = "background: rgba(231, 76, 60, 0.15); border: 1px solid rgba(231, 76, 60, 0.4); color: #e74c3c; padding: 0.85rem 1rem; border-radius: 6px; font-size: 0.9rem; display: flex; align-items: center; gap: 0.6rem;";
            existingAvailNotice.innerHTML = '<i class="fa fa-lock"></i> <div><strong>Availability Locked:</strong> Submissions are closed. Availability is in read-only mode and cannot be modified.</div>';
            availContainer.insertBefore(existingAvailNotice, availContainer.firstChild);
        }
        if (availNotes) availNotes.disabled = true;
        presetButtons.forEach(btn => btn.disabled = true);
        document.querySelectorAll(".btn-save-availability, .btn-reset-availability").forEach(btn => btn.disabled = true);
    } else {
        if (existingAvailNotice) existingAvailNotice.remove();
        if (availNotes) availNotes.disabled = false;
        presetButtons.forEach(btn => btn.disabled = false);
    }

    renderMySubmissions();
    buildAvailabilityCalendar();
}

function renderHeroMeta() {
    if (!currentEvent) return;
    if ($("hero-title")) $("hero-title").textContent = currentEvent.title || "Prince of Persia Marathon";
    if ($("hero-desc")) $("hero-desc").textContent = currentEvent.description || "";

    const socialEl = $("hero-social-links");
    if (socialEl) {
        const links = [
            { url: currentEvent.discord_url, cls: "discord", icon: "discord", title: "PoPRuns Discord Server" },
            { url: currentEvent.youtube_url, cls: "youtube", icon: "youtube", title: "PoPRuns YouTube Channel" },
            { url: currentEvent.twitch_url, cls: "twitch", icon: "twitch", title: "PoPRuns Twitch Channel" }
        ].filter(l => Boolean(l.url));
        socialEl.innerHTML = links.map(l => `<a href="${escapeHTML(l.url)}" target="_blank" rel="noopener" class="hero-social-icon-btn ${l.cls}" title="${l.title}"><i class="fa-brands fa-${l.icon}"></i></a>`).join("");
        socialEl.style.display = links.length ? "inline-flex" : "none";
    }

    const metaStatus = $("meta-status");
    if (metaStatus) {
        metaStatus.className = `meta-pill ${currentEvent.submissions_open ? "open" : "closed"}`;
        metaStatus.innerHTML = `<i class="fa fa-door-${currentEvent.submissions_open ? "open" : "closed"}"></i> Submissions ${currentEvent.submissions_open ? "Open" : "Closed"}`;
    }

    const startDate = new Date(currentEvent.start_date), endDate = new Date(currentEvent.end_date);
    const opts = { month: "short", day: "numeric", year: "numeric" };
    if ($("meta-dates")) $("meta-dates").innerHTML = `<i class="fa fa-calendar-alt"></i> ${startDate.toLocaleDateString(undefined, opts)} - ${endDate.toLocaleDateString(undefined, opts)}`;
    if ($("meta-countdown")) $("meta-countdown").innerHTML = `<i class="fa fa-clock"></i> Starts in ${Math.max(0, Math.ceil((startDate - new Date()) / (1000 * 60 * 60 * 24)))} days`;
}

function toggleHeroSection() {
    const hero = $("marathon-hero");
    const toggleBtn = $("hero-toggle-btn");
    if (!hero) return;

    const isCollapsed = hero.classList.toggle("collapsed");
    if (toggleBtn) {
        toggleBtn.setAttribute("aria-expanded", String(!isCollapsed));
    }
}
