/**
 * Small helpers shared by several pages.
 * Load this before the scripts that use it, with the same loading mode (both deferred, or both not).
 */

function escapeHTML(value) {
    if (!value) return "";
    return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

// Anything other than a web link (e.g. "javascript:") must never end up in a link or window.open
function isHttpUrl(url) {
    return /^https?:\/\//i.test(url || "");
}

// "01:25:00" and "25:00" are read as HH:MM:SS and MM:SS; a lone number is minutes. Returns 0 if unreadable.
function parseTimeToSeconds(timeStr) {
    if (!timeStr) return 0;
    const parts = timeStr.split(":").map(Number);
    if (parts.some(isNaN)) return 0;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return parts.length === 1 ? parts[0] * 60 : 0;
}

// Offset from UTC, as of now
function getTimezoneOffsetMinutes(timeZone) {
    try {
        const now = new Date();
        const utcDate = new Date(now.toLocaleString("en-US", { timeZone: "UTC" }));
        const targetDate = new Date(now.toLocaleString("en-US", { timeZone }));
        return Math.round((targetDate.getTime() - utcDate.getTime()) / (60 * 1000));
    } catch (e) {
        return 0;
    }
}

function formatTimezoneOffset(offsetMinutes) {
    const sign = offsetMinutes >= 0 ? "+" : "-";
    const abs = Math.abs(offsetMinutes);
    return `UTC${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

// <option> list of every known timezone, ordered by offset
function buildTimezoneOptionsHtml(selectedTimezone, detectedTimezone) {
    let timezones = [];
    if (typeof Intl.supportedValuesOf === "function") {
        try { timezones = Intl.supportedValuesOf("timeZone"); } catch (e) {}
    }
    if (!timezones.length) {
        timezones = [
            "UTC", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles",
            "Europe/London", "Europe/Paris", "Europe/Berlin", "Europe/Helsinki", "Europe/Moscow",
            "Asia/Dubai", "Asia/Kolkata", "Asia/Bangkok", "Asia/Singapore", "Asia/Tokyo",
            "Australia/Sydney", "Pacific/Auckland", "America/Sao_Paulo"
        ];
    }

    return Array.from(new Set([...timezones, detectedTimezone, "UTC"]))
        .map(tz => {
            const offset = getTimezoneOffsetMinutes(tz);
            return { tz, offset, label: `(${formatTimezoneOffset(offset)}) ${tz.replace(/_/g, " ")}` };
        })
        .sort((a, b) => a.offset - b.offset || a.label.localeCompare(b.label))
        .map(item => `<option value="${item.tz}" ${item.tz === selectedTimezone ? "selected" : ""}>${item.label}</option>`)
        .join("");
}
