"use strict";
/**
 * src/theme.ts — Anti-Framing Guard & FOUC-Free Light / Dark / System Theme Controller
 *
 * Loaded synchronously in `<head>` of extension pages (`options.html` and `help.html`).
 *
 * Security & UX Design:
 *  1. Clickjacking Defense (`window.top !== window.self`):
 *     Because `options.html` and `help.html` are listed in `web_accessible_resources` (so Firefox
 *     can open them from Bastion tabs without a background service worker), a compromised page on
 *     `*.bastion.azure.com` could otherwise embed `options.html` inside a transparent `<iframe>`
 *     to trick a user into enabling Quick-Fire mode. Since `options_ui.open_in_tab` is `true`,
 *     legitimate extension pages ALWAYS run as top-level tabs—so framed loads are aborted immediately.
 *
 *  2. Zero-FOUC Theme Hydration (`localStorage` + `storage.sync`):
 *     Manifest V3 CSP blocks inline `<script>` tags, and `storage.sync.get()` is async. Mirroring
 *     the user's non-default theme preference in extension-origin `localStorage` lets this external
 *     `<head>` script set `<meta name="color-scheme">` and `<html data-theme="...">` synchronously
 *     BEFORE `<body>` paints, eliminating white/dark flashes on load.
 */
(() => {
    // Block iframe embedding to prevent Clickjacking against extension settings.
    if (window.top !== window.self) {
        document.documentElement.style.display = "none";
        throw new Error("CopyType Bastion extension pages cannot be embedded in frames.");
    }
    const api = typeof browser !== "undefined" ? browser : typeof chrome !== "undefined" ? chrome : undefined;
    const STORAGE_KEY = "copytype-theme";
    function normalizeTheme(value) {
        return value === "light" || value === "dark" || value === "system" ? value : "system";
    }
    function getSystemScheme() {
        try {
            return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
        }
        catch {
            return "dark";
        }
    }
    function resolveEffectiveScheme(theme) {
        const normalized = normalizeTheme(theme);
        return normalized === "system" ? getSystemScheme() : normalized;
    }
    /**
     * Synchronizes `<meta name="color-scheme">`, `<html data-theme="...">`, and `localStorage`.
     * Setting `color-scheme` on `:root` (`<html>`) drives CSS `light-dark()` tokens and native
     * browser scrollbars/inputs in a single pass.
     */
    function applyThemeToDocument(theme) {
        const normalized = normalizeTheme(theme);
        const meta = document.querySelector('meta[name="color-scheme"]');
        if (meta) {
            meta.content = normalized === "system" ? "light dark" : normalized;
        }
        if (normalized === "system") {
            delete document.documentElement.dataset.theme;
        }
        else {
            document.documentElement.dataset.theme = normalized;
        }
        try {
            if (normalized === "system") {
                localStorage.removeItem(STORAGE_KEY);
            }
            else {
                localStorage.setItem(STORAGE_KEY, normalized);
            }
        }
        catch {
            // Ignore restricted storage contexts
        }
    }
    /**
     * Smart 2-state toggle: flips to the opposite of what is currently rendered on screen,
     * returning `"system"` whenever the target matches the OS preference so automatic day/night
     * switching stays active unless the user explicitly overrides the OS scheme.
     */
    function computeToggledTheme(currentTheme) {
        const rendered = resolveEffectiveScheme(currentTheme);
        const target = rendered === "dark" ? "light" : "dark";
        return target === getSystemScheme() ? "system" : target;
    }
    // 1. Apply cached override synchronously before `<body>` paints.
    try {
        applyThemeToDocument(localStorage.getItem(STORAGE_KEY) || "system");
    }
    catch {
        applyThemeToDocument("system");
    }
    function syncPageThemeButton() {
        const btn = document.getElementById("btnPageTheme");
        if (!btn)
            return;
        const current = document.documentElement.dataset.theme || "system";
        const effective = resolveEffectiveScheme(current);
        if (effective === "dark") {
            btn.textContent = "☀ Light";
            btn.title = "Switch to light theme";
        }
        else {
            btn.textContent = "☾ Dark";
            btn.title = "Switch to dark theme";
        }
    }
    // 2. Reconcile with `storage.sync` and listen for cross-tab / Bastion-panel theme updates.
    if (api?.storage?.sync) {
        void (async () => {
            try {
                const res = await api.storage.sync.get({ theme: "system" });
                applyThemeToDocument(res?.theme);
                syncPageThemeButton();
            }
            catch {
                // Ignore storage errors
            }
        })();
        api.storage.onChanged?.addListener((changes, area) => {
            if (area === "sync" && changes.theme) {
                applyThemeToDocument(changes.theme.newValue);
                syncPageThemeButton();
            }
        });
    }
    window.addEventListener("storage", (e) => {
        if (e.key === STORAGE_KEY) {
            applyThemeToDocument(e.newValue || "system");
            syncPageThemeButton();
        }
    });
    window.addEventListener("DOMContentLoaded", () => {
        const btn = document.getElementById("btnPageTheme");
        if (btn) {
            syncPageThemeButton();
            btn.addEventListener("click", async (e) => {
                if (!e.isTrusted)
                    return;
                const current = document.documentElement.dataset.theme || "system";
                const next = computeToggledTheme(current);
                applyThemeToDocument(next);
                syncPageThemeButton();
                if (api?.storage?.sync) {
                    try {
                        await api.storage.sync.set({ theme: next });
                    }
                    catch {
                        // Ignore storage errors
                    }
                }
            });
        }
        const btnSettings = document.getElementById("btnPageSettings");
        if (btnSettings && api?.runtime?.openOptionsPage) {
            btnSettings.addEventListener("click", (e) => {
                if (!e.isTrusted)
                    return;
                void api.runtime.openOptionsPage();
            });
        }
    });
    try {
        window.matchMedia?.("(prefers-color-scheme: dark)")?.addEventListener?.("change", syncPageThemeButton);
    }
    catch {
        // Ignore environments without matchMedia listener
    }
    window.CopyTypeTheme = {
        normalizeTheme,
        getSystemScheme,
        resolveEffectiveScheme,
        applyThemeToDocument,
        computeToggledTheme
    };
})();
