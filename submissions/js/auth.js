/**
 * Sign-in, the user's profile and the profile dialog
 */

// Supabase & Auth
function initSupabase() {
    const isConfigured = typeof CONFIG !== "undefined" && CONFIG.SUPABASE_URL && !CONFIG.SUPABASE_URL.includes("your-project-ref") &&
                         CONFIG.SUPABASE_ANON_KEY && !CONFIG.SUPABASE_ANON_KEY.includes("your-anon-public-key");

    if (!isConfigured) {
        if ($("config-banner")) $("config-banner").classList.add("active");
        console.warn("Supabase credentials not configured in submissions/config.js");
        return;
    }

    try {
        if (window.supabase?.createClient) {
            supabaseClient = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY);
        } else {
            console.error("Supabase SDK library not loaded from CDN.");
            return;
        }

        supabaseClient.auth.onAuthStateChange(async (event, session) => {
            if (event === "SIGNED_IN" || event === "INITIAL_SESSION") {
                if (session?.user && (!currentUser || currentUser.id !== session.user.id)) {
                    currentUser = session.user;
                    await loadUserProfile();
                    await loadMySubmissions();
                    await loadUserAvailability();
                }
            } else if (event === "SIGNED_OUT") {
                currentUser = currentProfile = null;
                userSubmissions = [];
                selectedAvailabilitySlots.clear();
                updateAuthUI();
            }
        });

        supabaseClient.auth.getSession().then(({ data: { session } }) => {
            if (session?.user && !currentUser) {
                currentUser = session.user;
                loadUserProfile();
                loadMySubmissions();
                loadUserAvailability();
            } else if (!session?.user) {
                updateAuthUI();
            }
        });
    } catch (err) {
        console.error("Failed to initialize Supabase:", err);
    }
}

async function loginWithDiscord() {
    if (!supabaseClient) return showToast("Supabase is not configured yet in submissions/config.js", "error");
    const { error } = await supabaseClient.auth.signInWithOAuth({
        provider: "discord", options: { scopes: "identify", redirectTo: window.location.origin + window.location.pathname }
    });
    if (error) showToast("Login failed: " + error.message, "error");
}

async function loginWithTwitch() {
    if (!supabaseClient) return showToast("Supabase is not configured yet in submissions/config.js", "error");
    const { error } = await supabaseClient.auth.signInWithOAuth({
        provider: "twitch", options: { redirectTo: window.location.origin + window.location.pathname }
    });
    if (error) showToast("Login failed: " + error.message, "error");
}

async function logout() {
    if (!supabaseClient) return;
    await supabaseClient.auth.signOut();
    currentUser = currentProfile = null;
    userSubmissions = [];
    selectedAvailabilitySlots.clear();
    updateAuthUI();
    showToast("Successfully logged out.", "success");
}

function handleAuthFailure(error) {
    if (!error) return false;
    if (error.status === 401 || error.status === 403 || error.code === "401" || error.code === "403" ||
        error.message?.includes("JWT") || error.message?.includes("token is expired") || error.message?.includes("invalid claim")) {
        console.warn("Auth error returned, resetting session:", error);
        logout();
        return true;
    }
    return false;
}

async function loadUserProfile() {
    if (!supabaseClient || !currentUser) return;
    try {
        // An RPC because pronouns and the admin flag are not readable from the profiles table itself
        const { data, error } = await supabaseClient.rpc("my_profile").single();
        if (error && (error.code === "PGRST116" || handleAuthFailure(error))) { await logout(); return; }

        currentProfile = data || {
            id: currentUser.id,
            display_name: currentUser.user_metadata?.full_name || currentUser.user_metadata?.user_name || "Runner",
            avatar_url: currentUser.user_metadata?.avatar_url || "",
            is_admin: false
        };

        updateAuthUI();
        updateSubmissionsOpenState();
    } catch (err) {
        console.error("Error loading profile:", err);
    }
}

function updateAuthUI() {
    const isAuth = Boolean(currentUser && currentProfile);
    if ($("auth-section")) $("auth-section").style.display = isAuth ? "none" : "flex";
    if ($("user-profile")) $("user-profile").style.display = isAuth ? "flex" : "none";
    if ($("tab-admin-btn")) $("tab-admin-btn").style.display = isAuth && currentProfile.is_admin ? "flex" : "none";
    if ($("submit-login-prompt")) $("submit-login-prompt").style.display = isAuth ? "none" : "block";
    if ($("submission-form")) $("submission-form").style.display = isAuth ? "block" : "none";

    if (isAuth) {
        if ($("user-display-name")) $("user-display-name").textContent = currentProfile.display_name;
        if ($("user-avatar")) $("user-avatar").src = safeAvatarUrl(currentProfile.avatar_url);
        if ($("user-admin-badge")) $("user-admin-badge").style.display = currentProfile.is_admin ? "inline-block" : "none";
    }
}

// Profile Modal
function openProfileModal() {
    if (!currentProfile) return;
    if ($("profile-display-name")) $("profile-display-name").value = currentProfile.display_name || "";
    if ($("profile-pronouns")) $("profile-pronouns").value = currentProfile.pronouns || "";

    const accountsEl = $("profile-connected-accounts");
    if (accountsEl) {
        let html = "";
        if (currentProfile.discord_username) {
            html += `<span class="badge" style="background: rgba(88, 101, 242, 0.2); color: #7289da; border: 1px solid rgba(88, 101, 242, 0.4); font-size: 0.85rem; padding: 0.25rem 0.6rem;"><i class="fa-brands fa-discord"></i> @${escapeHTML(currentProfile.discord_username)}</span> `;
        }
        if (currentProfile.twitch_username) {
            html += `<span class="badge" style="background: rgba(145, 71, 255, 0.2); color: #a970ff; border: 1px solid rgba(145, 71, 255, 0.4); font-size: 0.85rem; padding: 0.25rem 0.6rem;"><i class="fa-brands fa-twitch"></i> ${escapeHTML(currentProfile.twitch_username)}</span>`;
        }
        accountsEl.innerHTML = html || '<span style="color: var(--text-muted); font-size: 0.85rem; font-style: italic;">No OAuth username stored yet (log out and log in to sync).</span>';
    }
    openModal("profile-modal");
}

async function handleProfileUpdate(e) {
    e.preventDefault();
    if (!supabaseClient || !currentUser) return;

    const displayName = $("profile-display-name")?.value.trim() || "";
    const pronouns = $("profile-pronouns")?.value.trim() || "";

    try {
        const { error } = await supabaseClient.from("profiles").update({ display_name: displayName, pronouns, updated_at: new Date().toISOString() }).eq("id", currentUser.id);
        if (error) throw error;
        currentProfile.display_name = displayName;
        currentProfile.pronouns = pronouns;
        updateAuthUI();
        closeModal("profile-modal");
        showToast("Profile updated successfully!", "success");
    } catch (err) {
        showToast("Failed to update profile: " + err.message, "error");
    }
}
