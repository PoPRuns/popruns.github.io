/**
 * Availability tab: timezone and the half-hour calendar
 */

window.addEventListener("mouseup", () => {
    if (isDragging) {
        isDragging = false;
        dragMode = dragStartSlotKey = dragInitialSelection = null;
        updateAvailabilityDirtyState();
    }
});

function tzSlotToUtcDate(dayKey, timeStr, timeZone) {
    const [y, m, d] = dayKey.split("-").map(Number);
    const [hr, min] = timeStr.split(":").map(Number);
    const utcDate = new Date(Date.UTC(y, m - 1, d, hr, min, 0));
    const invDate = new Date(utcDate.toLocaleString("en-US", { timeZone: "UTC" }));
    const targetDate = new Date(utcDate.toLocaleString("en-US", { timeZone }));
    return new Date(utcDate.getTime() + (invDate.getTime() - targetDate.getTime()));
}

function utcDateToTzSlot(utcDate, timeZone) {
    const fDate = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    const fTime = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hour12: false });
    return `${fDate.format(utcDate)}T${fTime.format(utcDate)}`;
}

function setupTimezone() {
    if ($("tz-select")) $("tz-select").innerHTML = buildTimezoneOptionsHtml(selectedTimezone, detectedTimezone);
}

function applyTimezoneChange(newTz) {
    if (newTz === selectedTimezone) return;

    const translate = (set) => {
        const res = new Set();
        set.forEach(k => {
            const [d, t] = k.split("T");
            res.add(utcDateToTzSlot(tzSlotToUtcDate(d, t, selectedTimezone), newTz));
        });
        return res;
    };

    selectedAvailabilitySlots = translate(selectedAvailabilitySlots);
    savedAvailabilitySlots = translate(savedAvailabilitySlots);
    selectedTimezone = newTz;

    if ($("tz-select")) $("tz-select").value = selectedTimezone;

    buildAvailabilityCalendar();
    showToast(`Timezone set to ${selectedTimezone.replace(/_/g, " ")}`, "info");
}

function handleTimezoneChange(e) {
    applyTimezoneChange(e.target.value);
}

function resetToDetectedTimezone() {
    if (selectedTimezone === detectedTimezone) return;
    applyTimezoneChange(detectedTimezone);
}

function updateAvailabilityDirtyState() {
    const currentNotes = $("avail-notes")?.value.trim() || "";
    let isDirty = currentNotes !== savedAvailabilityNotes || selectedAvailabilitySlots.size !== savedAvailabilitySlots.size;
    if (!isDirty) {
        for (const slot of selectedAvailabilitySlots) {
            if (!savedAvailabilitySlots.has(slot)) { isDirty = true; break; }
        }
    }

    $$(".btn-save-availability").forEach(btn => {
        btn.disabled = !isDirty;
        btn.classList.toggle("btn-disabled", !isDirty);
        btn.title = isDirty ? "Save your availability" : "No unsaved changes";
    });

    $$(".btn-reset-availability").forEach(btn => {
        btn.disabled = !isDirty;
        btn.classList.toggle("btn-disabled", !isDirty);
        btn.title = isDirty ? "Reset to saved state" : "No unsaved changes";
    });
}

function buildAvailabilityCalendar() {
    if (!currentEvent) return;
    const listEl = $("availability-days-list");
    if (!listEl) return;
    listEl.innerHTML = "";
    slotElementsMap.clear();

    const isLocked = !currentEvent.submissions_open && (!currentProfile || !currentProfile.is_admin);
    const startUtc = new Date(currentEvent.start_date), endUtc = new Date(currentEvent.end_date);
    const startUtcMs = startUtc.getTime(), endUtcMs = endUtc.getTime();

    const [startDayY, startDayM, startDayD] = utcDateToTzSlot(startUtc, selectedTimezone).split("T")[0].split("-").map(Number);
    const [endDayY, endDayM, endDayD] = utcDateToTzSlot(endUtc, selectedTimezone).split("T")[0].split("-").map(Number);

    let currentDate = new Date(Date.UTC(startDayY, startDayM - 1, startDayD));
    const endBoundary = new Date(Date.UTC(endDayY, endDayM - 1, endDayD));

    while (currentDate <= endBoundary) {
        const dayKey = currentDate.toISOString().slice(0, 10);
        const [y, m, d] = dayKey.split("-").map(Number);

        const validSlots = [];
        for (let h = 0; h < 24; h++) {
            for (let min of [0, 30]) {
                const hourStr = `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
                const endH = min === 30 ? (h === 23 ? 0 : h + 1) : h;
                const endHourStr = `${String(endH).padStart(2, "0")}:${min === 30 ? "00" : "30"}`;
                const slotKey = `${dayKey}T${hourStr}`;
                const slotStartMs = tzSlotToUtcDate(dayKey, hourStr, selectedTimezone).getTime();

                if (slotStartMs >= startUtcMs && slotStartMs < endUtcMs) {
                    validSlots.push({ slotKey, hourStr, endHourStr });
                }
            }
        }

        if (validSlots.length > 0) {
            const dayTitle = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "short", day: "numeric" }).format(new Date(y, m - 1, d));
            const dayCard = document.createElement("div");
            dayCard.className = "avail-day-card";
            dayCard.style.marginBottom = "1rem";
            dayCard.innerHTML = `
                <div class="avail-day-title">
                    <span>${dayTitle}</span>
                    <button type="button" class="btn btn-secondary btn-sm" onclick="toggleWholeDay('${dayKey}')" ${isLocked ? 'disabled title="Availability locked"' : ''}>Toggle Day</button>
                </div>
                <div class="hours-grid" id="hours-${dayKey}"></div>
            `;
            listEl.appendChild(dayCard);

            const hoursContainer = dayCard.querySelector(`#hours-${dayKey}`);
            validSlots.forEach(({ slotKey, hourStr, endHourStr }) => {
                const slotBtn = document.createElement("div");
                slotBtn.className = "hour-slot" + (selectedAvailabilitySlots.has(slotKey) ? " selected" : "") + (isLocked ? " locked" : "");
                slotBtn.textContent = hourStr;
                slotBtn.title = `Slot start: ${hourStr} (Window: ${hourStr} - ${endHourStr})${isLocked ? ' [Read-only]' : ''}`;
                slotBtn.dataset.slot = slotKey;

                if (!isLocked) {
                    slotBtn.onmousedown = (e) => { e.preventDefault(); startDrag(slotBtn, slotKey); };
                    slotBtn.onmouseenter = () => onDragOver(slotBtn, slotKey);
                }

                slotElementsMap.set(slotKey, slotBtn);
                hoursContainer.appendChild(slotBtn);
            });
        }
        currentDate.setUTCDate(currentDate.getUTCDate() + 1);
    }
    updateAvailabilityDirtyState();
}

function startDrag(el, slotKey) {
    if (!currentEvent?.submissions_open && (!currentProfile || !currentProfile.is_admin)) return;
    isDragging = true;
    dragStartSlotKey = slotKey;
    dragInitialSelection = new Set(selectedAvailabilitySlots);

    if (selectedAvailabilitySlots.has(slotKey)) {
        dragMode = "deselect";
        selectedAvailabilitySlots.delete(slotKey);
        el.classList.remove("selected");
    } else {
        dragMode = "select";
        selectedAvailabilitySlots.add(slotKey);
        el.classList.add("selected");
    }
    updateAvailabilityDirtyState();
}

function onDragOver(el, slotKey) {
    if (!isDragging || !dragStartSlotKey) return;
    const tStart = tzSlotToUtcDate(dragStartSlotKey.split("T")[0], dragStartSlotKey.split("T")[1], selectedTimezone).getTime();
    const tCurrent = tzSlotToUtcDate(slotKey.split("T")[0], slotKey.split("T")[1], selectedTimezone).getTime();
    const minT = Math.min(tStart, tCurrent), maxT = Math.max(tStart, tCurrent);

    const rangeSlots = new Set();
    for (let t = minT; t <= maxT; t += THIRTY_MIN_MS) {
        const sKey = utcDateToTzSlot(new Date(t), selectedTimezone);
        if (slotElementsMap.has(sKey)) rangeSlots.add(sKey);
    }

    const newSelection = new Set(dragInitialSelection);
    if (dragMode === "select") rangeSlots.forEach(s => newSelection.add(s));
    else if (dragMode === "deselect") rangeSlots.forEach(s => newSelection.delete(s));

    selectedAvailabilitySlots = newSelection;
    slotElementsMap.forEach((btn, key) => btn.classList.toggle("selected", selectedAvailabilitySlots.has(key)));
}

function toggleWholeDay(dayKey) {
    if (!currentEvent?.submissions_open && (!currentProfile || !currentProfile.is_admin)) return;
    const container = $(`hours-${dayKey}`);
    if (!container) return;

    const slots = container.querySelectorAll(".hour-slot");
    const allSelected = Array.from(slots).every(s => s.classList.contains("selected"));

    slots.forEach(slot => {
        const slotKey = slot.dataset.slot;
        if (allSelected) { selectedAvailabilitySlots.delete(slotKey); slot.classList.remove("selected"); }
        else { selectedAvailabilitySlots.add(slotKey); slot.classList.add("selected"); }
    });
    updateAvailabilityDirtyState();
}

function setAvailabilityPreset(type) {
    if (!currentEvent?.submissions_open && (!currentProfile || !currentProfile.is_admin)) return;
    const allSlots = $$(".hour-slot");

    if (type === "clear") {
        selectedAvailabilitySlots.clear();
        allSlots.forEach(s => s.classList.remove("selected"));
        showToast("Cleared all availability slots.", "info");
    } else if (type === "all") {
        allSlots.forEach(s => { selectedAvailabilitySlots.add(s.dataset.slot); s.classList.add("selected"); });
        showToast("Selected all slots.", "success");
    } else if (type === "evenings") {
        allSlots.forEach(s => {
            const h = parseInt(s.dataset.slot.split("T")[1].split(":")[0], 10);
            if (h >= 18 && h <= 23) { selectedAvailabilitySlots.add(s.dataset.slot); s.classList.add("selected"); }
        });
        showToast("Selected evening hours (18:00 - 24:00).", "success");
    }
    updateAvailabilityDirtyState();
}

function resetAvailability() {
    if (!currentEvent?.submissions_open && (!currentProfile || !currentProfile.is_admin)) return;
    selectedAvailabilitySlots = new Set(savedAvailabilitySlots);
    if ($("avail-notes")) $("avail-notes").value = savedAvailabilityNotes;
    $$(".hour-slot").forEach(s => s.classList.toggle("selected", selectedAvailabilitySlots.has(s.dataset.slot)));
    updateAvailabilityDirtyState();
    showToast("Reset availability to saved state.", "info");
}

async function saveAvailability() {
    if (!supabaseClient || !currentUser || !currentEvent) return showToast("Please log in to save your availability.", "error");
    if (!currentEvent.submissions_open && (!currentProfile || !currentProfile.is_admin)) {
        return showToast("Availability editing is locked because submissions are closed.", "error");
    }

    const notes = $("avail-notes")?.value.trim() || "";
    const startTimestamps = Array.from(selectedAvailabilitySlots)
        .map(slotKey => {
            const [d, t] = slotKey.split("T");
            return tzSlotToUtcDate(d, t, selectedTimezone).getTime();
        })
        .sort((a, b) => a - b);

    const intervals = [];
    if (startTimestamps.length > 0) {
        let blockStart = startTimestamps[0], blockEnd = blockStart + THIRTY_MIN_MS;
        for (let i = 1; i < startTimestamps.length; i++) {
            const t = startTimestamps[i];
            if (t === blockEnd) {
                blockEnd = t + THIRTY_MIN_MS;
            } else {
                intervals.push({ event_id: currentEvent.id, user_id: currentUser.id, start_time: new Date(blockStart).toISOString(), end_time: new Date(blockEnd).toISOString(), notes });
                blockStart = t;
                blockEnd = t + THIRTY_MIN_MS;
            }
        }
        intervals.push({ event_id: currentEvent.id, user_id: currentUser.id, start_time: new Date(blockStart).toISOString(), end_time: new Date(blockEnd).toISOString(), notes });
    }

    try {
        $$(".btn-save-availability").forEach(b => { b.disabled = true; b.innerHTML = '<i class="fa fa-spinner fa-spin"></i> Saving...'; });
        await supabaseClient.from("availabilities").delete().eq("event_id", currentEvent.id).eq("user_id", currentUser.id);
        if (intervals.length > 0) {
            const { error } = await supabaseClient.from("availabilities").insert(intervals);
            if (error) throw error;
        }

        savedAvailabilitySlots = new Set(selectedAvailabilitySlots);
        savedAvailabilityNotes = notes;
        updateAvailabilityDirtyState();
        showToast(`Availability saved (${intervals.length} continuous ${intervals.length === 1 ? 'block' : 'blocks'}).`, "success");
    } catch (err) {
        console.error("Availability save error:", err);
        showToast("Failed to save availability: " + err.message, "error");
    } finally {
        $$(".btn-save-availability").forEach(b => b.innerHTML = '<i class="fa fa-save"></i> Save Availability');
        updateAvailabilityDirtyState();
    }
}

async function loadUserAvailability(force = false) {
    if (!supabaseClient || !currentUser || !currentEvent) return;
    if (!force && selectedAvailabilitySlots.size > 0) {
        let isDirty = selectedAvailabilitySlots.size !== savedAvailabilitySlots.size;
        if (!isDirty) {
            for (const s of selectedAvailabilitySlots) {
                if (!savedAvailabilitySlots.has(s)) { isDirty = true; break; }
            }
        }
        if (isDirty) return;
    }

    try {
        const { data, error } = await supabaseClient.from("availabilities").select("*").eq("event_id", currentEvent.id).eq("user_id", currentUser.id);
        if (error && handleAuthFailure(error)) return;
        if (error) throw error;

        selectedAvailabilitySlots.clear();
        let loadedNotes = "";

        if (data && data.length > 0) {
            data.forEach(item => {
                const startMs = new Date(item.start_time).getTime(), endMs = new Date(item.end_time).getTime();
                for (let t = startMs; t < endMs; t += THIRTY_MIN_MS) {
                    selectedAvailabilitySlots.add(utcDateToTzSlot(new Date(t), selectedTimezone));
                }
            });
            if (data[0].notes) {
                loadedNotes = data[0].notes;
                if ($("avail-notes")) $("avail-notes").value = loadedNotes;
            }
        }

        savedAvailabilitySlots = new Set(selectedAvailabilitySlots);
        savedAvailabilityNotes = loadedNotes;
        buildAvailabilityCalendar();
    } catch (err) {
        console.error("Error loading availability:", err);
    }
}
