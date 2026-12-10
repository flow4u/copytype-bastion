"use strict";
/**
 * src/background.ts — Manifest V3 Background Service Worker
 *
 * Security & Architectural Responsibilities:
 *  1. Ephemeral MV3 Design: Never stores mutable session state in globals (service workers sleep after
 *     ~30s of inactivity). Queries active tab status dynamically and reads preferences from `storage.sync`.
 *  2. Strict Host & Sender Verification: Validates `URL.protocol === "https:"` and exact `*.bastion.azure.com`
 *     hostname boundaries, plus `sender.id` and `sender.url` on every IPC message (`runtime.onMessage`).
 *  3. Schema-Sanitized Settings: Clamps numeric delays/countdowns and allowlists enum values so stale or
 *     tampered `storage.sync` entries cannot cause `NaN` timers or prototype pollution.
 *  4. Multi-Role Toolbar Action: Acts as a 1-click emergency kill switch (`STOP_TYPING`) whenever a Bastion
 *     session is busy, or triggers Quick-Fire / toggles the preview panel when idle.
 */
(() => {
    // Cross-browser WebExtension namespace (`browser` in Firefox, `chrome` in Chromium/Edge).
    const api = typeof browser !== "undefined" ? browser : chrome;
    const DEFAULT_SETTINGS = {
        typingDelayMs: 25,
        keyboardLayout: "us-intl",
        newlineMode: "windows-crlf",
        autoShowPanel: true,
        keepPreviewAfterTyping: false,
        quickFire: false,
        quickFireCountdownSec: 2,
        theme: "system"
    };
    const VALID_LAYOUTS = new Set([
        "us-intl",
        "us",
        "nl",
        "uk",
        "de",
        "fr",
        "es",
        "nordic"
    ]);
    const VALID_NEWLINE_MODES = new Set([
        "windows-crlf",
        "linux-lf",
        "linux-bracketed",
        "soft-shift-enter"
    ]);
    const VALID_THEMES = new Set(["system", "light", "dark"]);
    /**
     * Clamps an untrusted value to an integer in `[min, max]`, returning `fallback` on `NaN`/`Infinity`.
     */
    function clampInt(value, min, max, fallback) {
        const num = typeof value === "number" ? value : Number(value);
        if (!Number.isFinite(num))
            return fallback;
        return Math.max(min, Math.min(max, Math.round(num)));
    }
    /**
     * Sanitizes untrusted `storage.sync` records into a strictly valid `ExtensionSettings` object.
     * Why: `storage.sync` is untyped JSON synced across browser profiles; explicit allowlisting prevents
     * `NaN` propagation, invalid enum states, and prototype pollution (`__proto__` / `constructor` keys).
     */
    function sanitizeSettings(raw) {
        const src = raw && typeof raw === "object" ? raw : {};
        return {
            typingDelayMs: clampInt(src.typingDelayMs, 0, 100, DEFAULT_SETTINGS.typingDelayMs),
            keyboardLayout: VALID_LAYOUTS.has(src.keyboardLayout)
                ? src.keyboardLayout
                : DEFAULT_SETTINGS.keyboardLayout,
            newlineMode: VALID_NEWLINE_MODES.has(src.newlineMode)
                ? src.newlineMode
                : DEFAULT_SETTINGS.newlineMode,
            autoShowPanel: typeof src.autoShowPanel === "boolean" ? src.autoShowPanel : DEFAULT_SETTINGS.autoShowPanel,
            keepPreviewAfterTyping: typeof src.keepPreviewAfterTyping === "boolean"
                ? src.keepPreviewAfterTyping
                : DEFAULT_SETTINGS.keepPreviewAfterTyping,
            quickFire: typeof src.quickFire === "boolean" ? src.quickFire : DEFAULT_SETTINGS.quickFire,
            quickFireCountdownSec: clampInt(src.quickFireCountdownSec, 0, 10, DEFAULT_SETTINGS.quickFireCountdownSec),
            theme: VALID_THEMES.has(src.theme)
                ? src.theme
                : DEFAULT_SETTINGS.theme
        };
    }
    async function getSanitizedSettings() {
        const raw = await api.storage.sync.get(null);
        return sanitizeSettings(raw);
    }
    // Cached promise for reading `rules.json` within the current service-worker wake cycle.
    // Reset on failure so transient load issues never permanently break Paste Guard.
    let pasteRulesPromise = null;
    async function getPasteRules() {
        if (!pasteRulesPromise) {
            pasteRulesPromise = (async () => {
                try {
                    const response = await fetch(api.runtime.getURL("rules.json"));
                    if (!response.ok) {
                        throw new Error("Unable to load clipboard safety rules");
                    }
                    return (await response.json());
                }
                catch (err) {
                    pasteRulesPromise = null;
                    throw err;
                }
            })();
        }
        return pasteRulesPromise;
    }
    /**
     * Strictly validates that a URL belongs to an HTTPS Azure Bastion host (`*.bastion.azure.com`).
     * Why: Parsing with `new URL()` instead of `.includes()` or `.startsWith()` prevents subdomain/path
     * spoofing such as `https://bastion.azure.com.evil.example` or `http://` scheme downgrades.
     */
    function isBastionUrl(url) {
        if (!url)
            return false;
        try {
            const parsed = new URL(url);
            return (parsed.origin !== "null" &&
                parsed.protocol === "https:" &&
                (parsed.hostname === "bastion.azure.com" || parsed.hostname.endsWith(".bastion.azure.com")));
        }
        catch {
            return false;
        }
    }
    /**
     * Verifies that an incoming `runtime.onMessage` event originated from our own extension ID
     * AND either an HTTPS `*.bastion.azure.com` content-script frame or our own extension pages.
     * Why: Defense-in-depth at the privileged service-worker IPC boundary prevents sandboxed
     * `about:blank` / opaque `"null"` subframes or unexpected origins from invoking worker actions.
     */
    function isTrustedMessageSender(sender) {
        if (api.runtime.id && sender.id && sender.id !== api.runtime.id) {
            return false;
        }
        const senderUrl = sender.url || sender.tab?.url || "";
        if (isBastionUrl(senderUrl))
            return true;
        const ownOriginPrefix = api.runtime.getURL("");
        return Boolean(ownOriginPrefix && senderUrl.startsWith(ownOriginPrefix));
    }
    /**
     * Pings the content script in `tabId` to check whether a Bastion session frame is mounted (`ready`)
     * and whether keystroke injection / Quick-Fire countdown is currently running (`busy`).
     */
    async function pingBastionTab(tabId) {
        try {
            const res = await api.tabs.sendMessage(tabId, { action: "PING_BASTION" });
            return {
                ready: Boolean(res?.ready),
                busy: Boolean(res?.busy)
            };
        }
        catch {
            // Expected on non-Bastion tabs (where no content script is injected) or tabs still loading.
            return { ready: false, busy: false };
        }
    }
    async function setStopBadge(tabId) {
        try {
            await api.action.setBadgeText({ tabId, text: "STOP" });
            await api.action.setBadgeBackgroundColor({ tabId, color: "#ef4444" });
        }
        catch {
            // Ignore restricted browser pages or tabs closed mid-update.
        }
    }
    /**
     * Synchronizes the extension toolbar badge for `tabId`:
     *  - Non-Bastion tab -> blank badge (extension remains completely dormant)
     *  - Busy typing     -> red "STOP"
     *  - Quick-Fire mode -> blue "⚡"
     *  - Standard mode   -> green "ON"
     */
    async function updateBadge(tabId, forceBusy = null) {
        try {
            const tab = await api.tabs.get(tabId);
            const status = await pingBastionTab(tabId);
            const valid = isBastionUrl(tab.url) || status.ready;
            if (!valid) {
                await api.action.setBadgeText({ tabId, text: "" });
                return;
            }
            const busy = forceBusy !== null ? forceBusy : status.busy;
            if (busy) {
                await setStopBadge(tabId);
                return;
            }
            const settings = await getSanitizedSettings();
            if (settings.quickFire) {
                await api.action.setBadgeText({ tabId, text: "⚡" });
                await api.action.setBadgeBackgroundColor({ tabId, color: "#0284c7" });
            }
            else {
                await api.action.setBadgeText({ tabId, text: "ON" });
                await api.action.setBadgeBackgroundColor({ tabId, color: "#10b981" });
            }
        }
        catch {
            // Ignore restricted system pages (chrome://, edge://, about:).
        }
    }
    async function setupContextMenus() {
        await new Promise((resolve) => api.contextMenus.removeAll(resolve));
        api.contextMenus.create({
            id: "open-settings",
            title: "CopyType Bastion Settings",
            contexts: ["action"]
        });
        api.contextMenus.create({
            id: "open-help",
            title: "Help, SIA & User Guide",
            contexts: ["action"]
        });
    }
    // --- Top-Level MV3 Event Listeners (must register synchronously on worker startup) ---
    api.runtime.onInstalled.addListener(async () => {
        // Normalize existing preferences and backfill any newly introduced default keys.
        const existing = await api.storage.sync.get(null);
        await api.storage.sync.set({ ...sanitizeSettings(existing) });
        await setupContextMenus();
        // Re-inject fresh content scripts into already-open top-level Bastion tabs on extension reload.
        // Why `allFrames` is omitted: targeting only `{ tabId }` avoids Chrome injection errors on
        // sandboxed or `about:blank` subframes inside Bastion pages.
        const openTabs = await api.tabs.query({
            url: ["https://*.bastion.azure.com/*"]
        });
        for (const tab of openTabs) {
            if (!tab.id || !isBastionUrl(tab.url))
                continue;
            try {
                await api.scripting.executeScript({
                    target: { tabId: tab.id },
                    func: () => {
                        const oldHost = document.getElementById("copytype-bastion-host");
                        if (oldHost)
                            oldHost.remove();
                        window.__COPYTYPE_BASTION_READY__ = false;
                    }
                });
                await api.scripting.executeScript({
                    target: { tabId: tab.id },
                    files: ["keymap.js", "content.js"]
                });
                await updateBadge(tab.id);
            }
            catch {
                // Ignore tabs that are mid-navigation or closing.
            }
        }
    });
    api.contextMenus.onClicked.addListener(async (info) => {
        if (info.menuItemId === "open-settings") {
            await api.runtime.openOptionsPage();
        }
        else if (info.menuItemId === "open-help") {
            await api.tabs.create({ url: api.runtime.getURL("help.html") });
        }
    });
    api.tabs.onActivated.addListener(({ tabId }) => {
        void updateBadge(tabId);
    });
    api.tabs.onUpdated.addListener((tabId, changeInfo) => {
        if (changeInfo.status === "complete" || changeInfo.url) {
            void updateBadge(tabId);
        }
    });
    api.storage.onChanged.addListener(async () => {
        const [tab] = await api.tabs.query({ active: true, currentWindow: true });
        if (tab?.id)
            await updateBadge(tab.id);
    });
    api.action.onClicked.addListener(async (tab) => {
        if (!tab?.id)
            return;
        const status = await pingBastionTab(tab.id);
        const valid = isBastionUrl(tab.url) || status.ready;
        if (!valid)
            return;
        if (status.busy) {
            try {
                await api.tabs.sendMessage(tab.id, { action: "STOP_TYPING" });
            }
            catch {
                // Ignore if tab closed
            }
            await updateBadge(tab.id, false);
            return;
        }
        const settings = await getSanitizedSettings();
        try {
            // Forward toolbar click to `content.ts`, which discriminates single-click vs. double-click:
            //  - Quick-Fire ON:  single-click -> Quick-Fire, double-click -> Toggle preview panel
            //  - Quick-Fire OFF: single-click or double-click -> Toggle preview panel (debounced)
            await api.tabs.sendMessage(tab.id, { action: "TOOLBAR_CLICK", settings });
        }
        catch {
            // Ignore if Bastion frame is still initializing
        }
    });
    api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
        void (async () => {
            if (!msg?.action || !isTrustedMessageSender(sender)) {
                sendResponse({ ok: false });
                return;
            }
            if (msg.action === "OPEN_SETTINGS") {
                await api.runtime.openOptionsPage();
                sendResponse({ ok: true });
                return;
            }
            if (msg.action === "OPEN_HELP") {
                await api.tabs.create({ url: api.runtime.getURL("help.html") });
                sendResponse({ ok: true });
                return;
            }
            if (msg.action === "GET_PASTE_RULES") {
                try {
                    const config = await getPasteRules();
                    sendResponse({ ok: true, rules: config.rules });
                }
                catch {
                    sendResponse({ ok: false });
                }
                return;
            }
            if (msg.action === "BASTION_READY" && sender.tab?.id) {
                await updateBadge(sender.tab.id);
                sendResponse({ ok: true });
                return;
            }
            if (msg.action === "TYPING_STATE_CHANGED" && sender.tab?.id) {
                await updateBadge(sender.tab.id, Boolean(msg.busy));
                sendResponse({ ok: true });
                return;
            }
            if (msg.action === "BROADCAST_STOP" && sender.tab?.id) {
                try {
                    await api.tabs.sendMessage(sender.tab.id, { action: "STOP_TYPING" });
                }
                catch {
                    // Ignore if tab closed
                }
                await updateBadge(sender.tab.id, false);
                sendResponse({ ok: true });
                return;
            }
            sendResponse({ ok: false });
        })();
        // Keep the MV3 message channel open until `sendResponse` executes in the async block above.
        return true;
    });
})();
