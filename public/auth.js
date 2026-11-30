(() => {
    const authScreen = document.getElementById("authScreen");
    const appShell = document.querySelector(".app-shell");
    const mount = document.getElementById("authFormMount");
    const errorBox = document.getElementById("authError");
    let mode = "register";
    let busy = false;

    const readCookie = (name) => document.cookie.split("; ")
        .find((part) => part.startsWith(name + "="))
        ?.slice(name.length + 1);

    const csrfHeaders = () => {
        const token = readCookie("mq_csrf");
        return token ? { "x-csrf-token": decodeURIComponent(token) } : {};
    };

    // All product API calls share one refresh promise. This prevents concurrent
    // 401 responses (for example, dashboard stats + creator list) from rotating
    // the same refresh token twice and accidentally revoking the token family.
    let refreshPromise = null;
    let accessGeneration = 0;
    let authTransition = false;
    let sessionSyncGeneration = 0;
    let activeWorkspaceId = null;
    const authChannel = "BroadcastChannel" in window
        ? new BroadcastChannel("marquest-auth")
        : null;

    const broadcastSessionChange = () => {
        authChannel?.postMessage({ type: "session-changed" });
    };

    const refreshSession = () => {
        if (!refreshPromise) {
            refreshPromise = fetch("/api/auth/refresh", {
                method: "POST",
                credentials: "same-origin",
                headers: csrfHeaders()
            }).then((response) => {
                if (!response.ok) throw new Error("Session refresh failed.");
                accessGeneration += 1;
                return response;
            }).finally(() => {
                refreshPromise = null;
            });
        }
        return refreshPromise;
    };

    const request = async (url, options = {}) => {
        const method = String(options.method || "GET").toUpperCase();
        const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
        // This is a consistency guard only; the server still trusts the verified JWT claim.
        if (activeWorkspaceId && url.startsWith("/api/") && !url.startsWith("/api/auth/")) {
            headers["x-marquest-workspace-id"] = activeWorkspaceId;
        }
        const csrfToken = readCookie("mq_csrf");
        if (!["GET", "HEAD", "OPTIONS"].includes(method) && csrfToken) {
            headers["x-csrf-token"] ||= decodeURIComponent(csrfToken);
        }

        const send = () => fetch(url, {
            ...options,
            credentials: "same-origin",
            headers
        });

        const generationAtStart = accessGeneration;
        let response = await send();

        // Auth endpoints manage their own failures to avoid refresh recursion.
        if (response.status === 401 && !url.startsWith("/api/auth/") && !authTransition) {
            if (generationAtStart === accessGeneration) {
                try {
                    await refreshSession();
                } catch {
                    window.dispatchEvent(new CustomEvent("marquest:unauthorized"));
                }
            }

            // Another concurrent request may already have refreshed the cookie.
            if (generationAtStart !== accessGeneration) {
                response = await send();
            }
        }

        const result = await response.json().catch(() => ({}));
        if (!response.ok || result.success === false) {
            throw new Error(result.message || "Something went wrong. Please try again.");
        }
        return result;
    };

    // Existing feature modules use this shared request function.
    window.marquestRequest = request;

    const syncFromAnotherTab = async () => {
        const generation = ++sessionSyncGeneration;
        try {
            const result = await request("/api/auth/me");
            if (generation !== sessionSyncGeneration) return;
            showApp(result.data?.user);
        } catch {
            // Login/logout messages are sent after the cookie update completes.
            // Do not rotate refresh tokens here: every tab shares the same cookie.
            if (generation !== sessionSyncGeneration) return;
            showAuth("login");
        }
    };

    authChannel?.addEventListener("message", (event) => {
        if (event.data?.type === "session-changed") {
            void syncFromAnotherTab();
        }
    });

    const renderForm = () => {
        const registering = mode === "register";
        document.getElementById("authEyebrow").textContent = registering ? "GET STARTED" : "WELCOME BACK";
        document.getElementById("authTitle").textContent = registering ? "Create your workspace" : "Sign in to MarQuest";
        document.getElementById("authSubtitle").textContent = registering
            ? "Set up your space. Start building better relationships."
            : "Pick up where your next collaboration left off.";

        mount.innerHTML = `
            <form class="auth-form" id="authForm" novalidate>
                ${registering ? `
                    <label class="auth-field"><span>Your name</span><input name="name" type="text" autocomplete="name" maxlength="70" placeholder="e.g. Alex Morgan" required></label>
                    <label class="auth-field"><span>Workspace name <small>OPTIONAL</small></span><input name="workspaceName" type="text" maxlength="80" autocomplete="organization" placeholder="e.g. Pixel Forge Studio"></label>
                ` : ""}
                <label class="auth-field"><span>Email address</span><input name="email" type="email" autocomplete="email" maxlength="254" placeholder="you@example.com" required></label>
                <label class="auth-field"><span>Password</span><input name="password" type="password" autocomplete="${registering ? "new-password" : "current-password"}" minlength="${registering ? "10" : "1"}" maxlength="128" placeholder="${registering ? "At least 10 characters" : "Enter your password"}" required></label>
                ${registering ? '<p class="auth-password-note"><span>✳</span> Use at least 10 characters. Your password is securely hashed before it is stored.</p>' : ""}
                <button class="auth-submit" type="submit"><span>${registering ? "Create workspace" : "Sign in"}</span><b>↗</b></button>
            </form>
            ${registering ? "" : '<p class="auth-account-note">One browser profile can be signed into one MarQuest account at a time. Use a separate browser profile or private window to keep another account open.</p>'}
            <div class="auth-switch"><span>${registering ? "Already have a workspace?" : "New to MarQuest?"}</span><button type="button" id="authModeToggle">${registering ? "Sign in" : "Create an account"}</button></div>
        `;

        document.getElementById("authModeToggle").addEventListener("click", () => {
            mode = registering ? "login" : "register";
            errorBox.textContent = "";
            renderForm();
        });

        document.getElementById("authForm").addEventListener("submit", submitForm);
    };

    const showAuth = (nextMode = "register") => {
        // Do not leave the previous account's campaign cache in the hidden app.
        activeWorkspaceId = null;
        window.resetMarQuest?.();
        window.campaignsUI?.reset?.();
        mode = nextMode;
        authScreen.hidden = false;
        authScreen.setAttribute("aria-busy", "false");
        appShell.hidden = true;
        errorBox.textContent = "";
        renderForm();
    };

    const showApp = (user) => {
        // Every successful auth/refresh establishes the active account context.
        activeWorkspaceId = user?.workspaceId ? String(user.workspaceId) : null;
        window.resetMarQuest?.();
        window.campaignsUI?.reset?.();
        authScreen.hidden = true;
        authScreen.setAttribute("aria-busy", "false");
        appShell.hidden = false;
        document.getElementById("sidebarWorkspaceName").textContent = user?.workspaceName || "Your workspace";
        const name = user?.name || "MarQuest User";
        const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() || "").join("") || "M";
        document.getElementById("sidebarUserName").textContent = name;
        document.getElementById("sidebarUserRole").textContent = (user?.role || "member") + " account";
        document.getElementById("topbarAvatar").textContent = initials;
        document.getElementById("topbarAvatar").title = user?.email || name;
        const sidebarAvatar = document.querySelector(".profile-avatar");
        if (sidebarAvatar) sidebarAvatar.textContent = initials;
        window.initializeMarQuest?.();
    };

    const submitForm = async (event) => {
        event.preventDefault();
        if (busy) return;

        const form = event.currentTarget;
        const formData = new FormData(form);
        const registering = mode === "register";
        const payload = Object.fromEntries(formData.entries());
        const email = String(payload.email || "").trim().toLowerCase();
        const password = String(payload.password || "");
        const name = String(payload.name || "").trim();
        const workspaceName = String(payload.workspaceName || "").trim();
        payload.workspaceName = workspaceName;

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            errorBox.textContent = "Enter a valid email address.";
            form.elements.email.focus();
            return;
        }
        if (registering && name.length < 2) {
            errorBox.textContent = "Enter your name (at least 2 characters).";
            form.elements.name.focus();
            return;
        }
        if (registering && (password.length < 10 || password.length > 128)) {
            errorBox.textContent = "Your password must contain between 10 and 128 characters.";
            form.elements.password.focus();
            return;
        }
        if (registering && workspaceName.length === 1) {
            errorBox.textContent = "Workspace name must contain at least 2 characters.";
            form.elements.workspaceName.focus();
            return;
        }
        if (!registering && !password) {
            errorBox.textContent = "Enter your password.";
            form.elements.password.focus();
            return;
        }

        const submitButton = form.querySelector(".auth-submit");
        const formControls = mount.querySelectorAll("input, button");
        busy = true;
        form.setAttribute("aria-busy", "true");
        formControls.forEach((control) => { control.disabled = true; });
        submitButton.querySelector("span").textContent = registering ? "Creating workspace..." : "Signing in...";
        errorBox.textContent = "";

        try {
            const result = await request("/api/auth/" + (registering ? "register" : "login"), {
                method: "POST",
                body: JSON.stringify({ ...payload, email, password })
            });
            showApp(result.data?.user);
            broadcastSessionChange();
        } catch (error) {
            errorBox.textContent = error.message;
        } finally {
            busy = false;
            form.setAttribute("aria-busy", "false");
            formControls.forEach((control) => { control.disabled = false; });
            submitButton.querySelector("span").textContent = registering ? "Create workspace" : "Sign in";
        }
    };

    const logout = async () => {
        if (authTransition) return;
        authTransition = true;
        const logoutButton = document.getElementById("logoutButton");
        logoutButton.disabled = true;
        logoutButton.textContent = "Switching...";

        try {
            // Let an already-running refresh finish before revoking the latest token.
            if (refreshPromise) await refreshPromise.catch(() => {});
            await request("/api/auth/logout", { method: "POST", headers: csrfHeaders() });
        } catch (error) {
            // Local cookies may already be invalid; always return to the sign-in screen.
            console.warn("Sign-out request could not be completed:", error.message);
        } finally {
            showAuth("login");
            broadcastSessionChange();
            logoutButton.disabled = false;
            logoutButton.textContent = "Sign out";
            authTransition = false;
        }
    };

    document.getElementById("logoutButton").addEventListener("click", logout);
    window.addEventListener("marquest:unauthorized", () => showAuth("login"));

    // A refresh cookie can outlive the short access JWT. Try rotation before
    // showing the sign-in screen, including after the user reloads the page.
    const restoreSession = async () => {
        const generation = ++sessionSyncGeneration;
        try {
            let result;
            try {
                result = await request("/api/auth/me");
            } catch {
                await request("/api/auth/refresh", { method: "POST", headers: csrfHeaders() });
                result = await request("/api/auth/me");
            }
            if (generation !== sessionSyncGeneration) return;
            showApp(result.data?.user);
        } catch {
            if (generation !== sessionSyncGeneration) return;
            showAuth("register");
        }
    };

    void restoreSession();
})();
