import {
    broadcastSessionChange,
    csrfHeaders,
    isAuthTransition,
    request,
    setActiveWorkspaceId,
    setAuthTransition,
    subscribeSessionChanges,
    waitForRefresh
} from "./js/shared/apiClient.js";

(() => {
    const authScreen = document.getElementById("authScreen");
    const appShell = document.querySelector(".app-shell");
    const mount = document.getElementById("authFormMount");
    const errorBox = document.getElementById("authError");
    let mode = "register";
    let busy = false;

    let sessionSyncGeneration = 0;

    // Another tab may sign in or out because browser cookies are shared
    // across tabs in one browser profile.
    subscribeSessionChanges(async () => {
        const generation = ++sessionSyncGeneration;

        try {
            const result = await request("/api/auth/me");
            if (generation !== sessionSyncGeneration) return;
            showApp(result.data?.user);
        } catch {
            if (generation !== sessionSyncGeneration) return;
            showAuth("login");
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
        setActiveWorkspaceId(null);
        window.resetMarQuest?.();
        window.campaignsUI?.reset?.();
        window.resetGmailConnectionUI?.();
        mode = nextMode;
        authScreen.hidden = false;
        authScreen.setAttribute("aria-busy", "false");
        appShell.hidden = true;
        delete appShell.dataset.accountId;
        errorBox.textContent = "";
        renderForm();
    };

    const showApp = (user) => {
        // Every successful auth/refresh establishes the active account context.
        setActiveWorkspaceId(user?.workspaceId);
        window.resetMarQuest?.();
        window.campaignsUI?.reset?.();
        window.resetGmailConnectionUI?.();
        authScreen.hidden = true;
        authScreen.setAttribute("aria-busy", "false");
        appShell.hidden = false;
        appShell.dataset.accountId = user?.id || "";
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
        window.initializeGmailConnectionUI?.();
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
        if (isAuthTransition()) return;
        setAuthTransition(true);
        const logoutButton = document.getElementById("logoutButton");
        logoutButton.disabled = true;
        logoutButton.textContent = "Switching...";

        try {
            // Let an already-running refresh finish before revoking the latest token.
            await waitForRefresh();
            await request("/api/auth/logout", { method: "POST", headers: csrfHeaders() });
        } catch (error) {
            // Local cookies may already be invalid; always return to the sign-in screen.
            console.warn("Sign-out request could not be completed:", error.message);
        } finally {
            showAuth("login");
            broadcastSessionChange();
            logoutButton.disabled = false;
            logoutButton.textContent = "Sign out";
            setAuthTransition(false);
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
