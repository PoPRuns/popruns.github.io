/**
 * Start-up and tab navigation; load this last
 */

document.addEventListener("DOMContentLoaded", async () => {
    initSupabase();
    initUI();
    populateDynamicOptions();
    await loadActiveEvent();
    populateGameDropdown();
    setupTimezone();
});

function initUI() {
    const urlParams = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.substring(1));
    const errorDesc = urlParams.get("error_description") || hashParams.get("error_description");
    if (errorDesc) {
        showToast("Auth Error: " + decodeURIComponent(errorDesc.replace(/\+/g, " ")), "error");
        window.history.replaceState({}, document.title, window.location.pathname);
    }
    const hash = window.location.hash.replace("#", "");
    const validTabs = ["submit", "my-runs", "availability", "all-runs", "admin"];
    if (validTabs.includes(hash)) {
        switchTab(hash);
    } else {
        switchTab("submit");
    }
}

function switchTab(tabId) {
    $$(".tab-button, .tab-btn").forEach(b => {
        const matches = Boolean(b.getAttribute("onclick")?.includes(`'${tabId}'`));
        b.classList.toggle("active", matches);
        b.classList.toggle("tab-button-selected", matches);
    });
    $$(".tab-pane").forEach(p => p.classList.toggle("active", p.id === `tab-${tabId}`));
    window.location.hash = tabId;

    if (tabId === "admin") loadAdminSubmissions();
    else if (tabId === "all-runs") loadAllSubmissions();
    else if (tabId === "my-runs") loadMySubmissions();
}
