"use strict";
/**
 * src/options.ts — Controller for the CopyType Bastion Settings Page (`options.html`)
 *
 * Responsibilities & Defensive Design:
 *  - Hydrates form controls from `storage.sync` while sanitizing/clamping all numeric and enum values.
 *  - Syncs custom CSS range slider progress (`--control-value`) on `input`, while writing to
 *    `storage.sync` on `change` so rapid slider dragging cannot exceed browser sync write-rate quotas.
 *  - Requires `event.isTrusted` on interactive buttons and auto-saves every preference change.
 */
(() => {
    const api = typeof browser !== "undefined" ? browser : chrome;
    const typingDelayMs = document.getElementById("typingDelayMs");
    const delayLabel = document.getElementById("delayLabel");
    const keyboardLayout = document.getElementById("keyboardLayout");
    const newlineMode = document.getElementById("newlineMode");
    const newlineModeDesc = document.getElementById("newlineModeDesc");
    const themeSelect = document.getElementById("themeSelect");
    const optThemeSystem = document.getElementById("optThemeSystem");
    const autoShowPanel = document.getElementById("autoShowPanel");
    const keepPreviewAfterTyping = document.getElementById("keepPreviewAfterTyping");
    const quickFire = document.getElementById("quickFire");
    const quickFireCountdownSec = document.getElementById("quickFireCountdownSec");
    const countdownRow = document.getElementById("countdownRow");
    const status = document.getElementById("status");
    const SHELL_MODE_GUIDANCE = {
        "windows-crlf": "Sends Windows Enter (CRLF) with extra RDP console settle pacing for PowerShell, CMD, and Notepad.",
        "linux-lf": "Presses Enter after each line. Best for running sequential bash/zsh commands.",
        "linux-bracketed": "Wraps multi-line blocks in ESC [200~...201~ paste markers so vim, nano, and modern shells paste cleanly without staircase indenting or early execution (terminal only).",
        "soft-shift-enter": "Sends Shift+Enter to insert line breaks WITHOUT submitting early—ideal for PowerShell PSReadLine, RStudio, Jupyter, Python REPLs, or chat boxes."
    };
    let statusTimer = null;
    function clampInt(value, min, max, fallback) {
        const num = typeof value === "number" ? value : Number(value);
        if (!Number.isFinite(num))
            return fallback;
        return Math.max(min, Math.min(max, Math.round(num)));
    }
    function normalizeNewlineMode(value) {
        return typeof value === "string" && Object.hasOwn(SHELL_MODE_GUIDANCE, value)
            ? value
            : "windows-crlf";
    }
    function normalizeLayout(value) {
        return window.BastionKeymap.isValidLayoutId(value) ? value : "us-intl";
    }
    function normalizeTheme(value) {
        return window.CopyTypeTheme ? window.CopyTypeTheme.normalizeTheme(value) : "system";
    }
    function syncShellModeGuidance() {
        const mode = normalizeNewlineMode(newlineMode.value);
        const tip = SHELL_MODE_GUIDANCE[mode];
        newlineMode.title = tip;
        if (newlineModeDesc)
            newlineModeDesc.textContent = tip;
    }
    function showStatus(msg) {
        if (statusTimer)
            clearTimeout(statusTimer);
        status.textContent = msg;
        statusTimer = setTimeout(() => {
            status.textContent = "";
            statusTimer = null;
        }, 2400);
    }
    function updateSystemThemeOptionLabel() {
        if (!optThemeSystem)
            return;
        const sys = window.CopyTypeTheme?.getSystemScheme?.() || "dark";
        const label = sys === "dark" ? "Dark" : "Light";
        optThemeSystem.textContent = `System (Currently ${label})`;
    }
    function syncSliderUI() {
        const clamped = clampInt(typingDelayMs.value, 0, 100, 25);
        const val = String(clamped);
        delayLabel.textContent = `${val} ms`;
        typingDelayMs.setAttribute("aria-valuetext", `${val} milliseconds`);
        typingDelayMs.style.setProperty("--attr-min", typingDelayMs.min || "0");
        typingDelayMs.style.setProperty("--attr-max", typingDelayMs.max || "100");
        typingDelayMs.style.setProperty("--control-value", val);
    }
    /**
     * Dims Quick-Fire Countdown when Quick-Fire is unchecked.
     * Why `autoShowPanel` stays enabled: users frequently keep the floating preview panel open while
     * also using the toolbar icon for Quick-Fire typing.
     */
    function syncConditionalRows() {
        const isQuickFire = quickFire.checked;
        if (countdownRow)
            countdownRow.classList.toggle("row-disabled", !isQuickFire);
        quickFireCountdownSec.disabled = !isQuickFire;
    }
    async function persistSettings(customMessage = "✓ Saved") {
        const clampedDelay = clampInt(typingDelayMs.value, 0, 100, 25);
        const clampedCountdown = clampInt(quickFireCountdownSec.value, 0, 10, 2);
        typingDelayMs.value = String(clampedDelay);
        quickFireCountdownSec.value = String(clampedCountdown);
        const next = {
            typingDelayMs: clampedDelay,
            keyboardLayout: normalizeLayout(keyboardLayout.value),
            newlineMode: normalizeNewlineMode(newlineMode.value),
            theme: normalizeTheme(themeSelect.value),
            autoShowPanel: Boolean(autoShowPanel.checked),
            keepPreviewAfterTyping: Boolean(keepPreviewAfterTyping.checked),
            quickFire: Boolean(quickFire.checked),
            quickFireCountdownSec: clampedCountdown
        };
        window.CopyTypeTheme?.applyThemeToDocument?.(next.theme);
        await api.storage.sync.set({ ...next });
        showStatus(customMessage);
    }
    async function load() {
        updateSystemThemeOptionLabel();
        const raw = await api.storage.sync.get({
            typingDelayMs: 25,
            keyboardLayout: "us-intl",
            newlineMode: "windows-crlf",
            theme: "system",
            autoShowPanel: true,
            keepPreviewAfterTyping: false,
            quickFire: false,
            quickFireCountdownSec: 2
        });
        typingDelayMs.value = String(clampInt(raw.typingDelayMs, 0, 100, 25));
        syncSliderUI();
        keyboardLayout.value = normalizeLayout(raw.keyboardLayout);
        newlineMode.value = normalizeNewlineMode(raw.newlineMode);
        syncShellModeGuidance();
        themeSelect.value = normalizeTheme(raw.theme);
        window.CopyTypeTheme?.applyThemeToDocument?.(themeSelect.value);
        autoShowPanel.checked = typeof raw.autoShowPanel === "boolean" ? raw.autoShowPanel : true;
        keepPreviewAfterTyping.checked =
            typeof raw.keepPreviewAfterTyping === "boolean" ? raw.keepPreviewAfterTyping : false;
        quickFire.checked = typeof raw.quickFire === "boolean" ? raw.quickFire : false;
        quickFireCountdownSec.value = String(clampInt(raw.quickFireCountdownSec, 0, 10, 2));
        syncConditionalRows();
    }
    try {
        window.matchMedia?.("(prefers-color-scheme: dark)")?.addEventListener?.("change", () => {
            updateSystemThemeOptionLabel();
        });
    }
    catch {
        // Ignore if matchMedia change listener is unavailable
    }
    // Update visual slider fill on `input`; write to `storage.sync` on `change` to respect sync write quotas.
    typingDelayMs.addEventListener("input", syncSliderUI);
    typingDelayMs.addEventListener("change", () => void persistSettings());
    keyboardLayout.addEventListener("change", () => void persistSettings());
    newlineMode.addEventListener("change", () => {
        syncShellModeGuidance();
        void persistSettings();
    });
    themeSelect.addEventListener("change", () => void persistSettings());
    autoShowPanel.addEventListener("change", () => void persistSettings());
    keepPreviewAfterTyping.addEventListener("change", () => void persistSettings());
    quickFire.addEventListener("change", () => {
        syncConditionalRows();
        void persistSettings();
    });
    quickFireCountdownSec.addEventListener("change", () => void persistSettings());
    document.getElementById("btnAutoDetect")?.addEventListener("click", async (e) => {
        if (!e.isTrusted)
            return;
        const { layout, source } = await window.BastionKeymap.detectSystemLayoutDetailed();
        keyboardLayout.value = layout;
        const label = layout.toUpperCase();
        const msg = source === "hardware"
            ? `✓ Detected keyboard: ${label}`
            : source === "locale"
                ? `✓ Matched language: ${label} (verify)`
                : `✓ Defaulted to ${label}`;
        await persistSettings(msg);
    });
    document.getElementById("btnSave")?.addEventListener("click", (e) => {
        if (!e.isTrusted)
            return;
        void persistSettings("✓ Settings saved!");
    });
    document.getElementById("btnOpenHelp")?.addEventListener("click", (e) => {
        if (!e.isTrusted)
            return;
        void api.tabs.create({ url: api.runtime.getURL("help.html") });
    });
    void load();
})();
