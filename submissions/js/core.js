/**
 * State, constants and the helpers used across the page
 */

// Application state
let supabaseClient = null, currentUser = null, currentProfile = null, currentEvent = null;
let userSubmissions = [], allSubmissions = [], allAdminSubmissions = [];

// Timezone and availability state
let selectedAvailabilitySlots = new Set(), savedAvailabilitySlots = new Set(), savedAvailabilityNotes = "";
let detectedTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
let selectedTimezone = detectedTimezone;
let isDragging = false, dragMode = null, dragStartSlotKey = null, dragInitialSelection = null;
const slotElementsMap = new Map();

// Constants
const THIRTY_MIN_MS = 30 * 60 * 1000;
const MAX_ESTIMATE_SECONDS = 24 * 60 * 60; // also enforced by the database
// Listed explicitly because clients have no access to admin_notes, so select("*") is rejected (see schema.sql)
const SUBMISSION_COLUMNS = "id, event_id, user_id, game, category, platform, ratio, estimate_seconds, video_url, run_type, co_runners, notes, status, created_at, updated_at";

const $ = (id) => document.getElementById(id);
const $$ = (sel) => document.querySelectorAll(sel);

// Avatars come from the OAuth providers; loading any other host would let its owner track viewers
const DEFAULT_AVATAR = "/static/images/popruns_logo.webp";
const safeAvatarUrl = (url) => /^https:\/\/(cdn\.discordapp\.com|static-cdn\.jtvnw\.net)\//i.test(url || "") ? url : DEFAULT_AVATAR;

function getRunnerDisplayInfo(profile) {
    const name = profile?.display_name || "Runner";
    const avatar = safeAvatarUrl(profile?.avatar_url);
    const discord = profile?.discord_username ? `Discord: @${profile.discord_username}` : "";
    const twitch = profile?.twitch_username ? `Twitch: ${profile.twitch_username}` : "";
    return { name, avatar, discord, twitch, tooltip: [name, discord, twitch].filter(Boolean).join(" | ") };
}

function renderStatusBadge(status) {
    const safeStatus = escapeHTML(status);
    return `<span class="badge badge-${safeStatus}">${safeStatus}</span>`;
}

function renderVideoLink(url) {
    if (!isHttpUrl(url)) return '<span style="color: var(--text-muted);">Invalid video link</span>';
    return `<a href="${escapeHTML(url)}" target="_blank" rel="noopener noreferrer" style="color: var(--accent-blue);">Video Proof <i class="fa fa-external-link-alt"></i></a>`;
}

function openModal(id) { const m = $(id); if (m) m.classList.add("open"); }
function closeModal(id) { const m = $(id); if (m) m.classList.remove("open"); }

function showToast(message, type = "info") {
    const container = $("toast-container");
    if (!container) return;
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    const icon = type === "success" ? "check-circle" : (type === "error" ? "exclamation-triangle" : "info-circle");
    toast.innerHTML = `<i class="fa fa-${icon}"></i> <span>${escapeHTML(message)}</span>`;
    container.appendChild(toast);
    setTimeout(() => { toast.style.opacity = "0"; setTimeout(() => toast.remove(), 300); }, 4000);
}

function formatSecondsToTime(sec) {
    if (!sec) return "00:00:00";
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatSecondsToHoraro(sec) {
    return `PT${Math.floor(sec / 3600)}H${Math.floor((sec % 3600) / 60)}M${sec % 60}S`;
}
