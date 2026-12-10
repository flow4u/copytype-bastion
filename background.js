/**
 * background.js — Manifest V3 Background Service Worker
 *
 * Responsibilities:
 *  1. Seed default user settings and build toolbar right-click context menus on install/reload.
 *  2. Maintain per-tab toolbar badge state ("ON", "⚡" for Quick-Fire, "STOP" in red while typing,
 *     or blank on non-Bastion tabs) without keeping ephemeral state in global variables.
 *  3. Route toolbar icon clicks: acts as an emergency STOP when a Bastion tab is actively typing,
 *     or triggers Quick-Fire / toggles the floating panel when idle.
 *  4. Serve bundled Paste Guard rules (`rules.json`) and open extension pages (`options.html`,
 *     `help.html`) on behalf of content scripts running inside `*.bastion.azure.com`.
 */

// Cross-browser WebExtension namespace (`browser` in Firefox, `chrome` in Chromium/Edge).
const api = typeof browser !== "undefined" ? browser : chrome;

// Default user preferences synced across devices via `storage.sync`.
// Note: Clipboard contents are NEVER stored here—only UI and pacing preferences.
const DEFAULT_SETTINGS = {
  typingDelayMs: 25,
  keyboardLayout: "us-intl",
  newlineMode: "windows-crlf",
  autoShowPanel: true,
  quickFire: false,
  quickFireCountdownSec: 2,
  theme: "system"
};

// Cached promise for reading `rules.json` within the current service-worker lifetime.
// Cleared automatically on failure so a transient read hiccup never bricks future checks.
let pasteRulesPromise = null;

/**
 * Loads and parses the bundled `rules.json` file containing Paste Guard regex patterns.
 * Resets the cached promise if loading fails so subsequent attempts can retry cleanly.
 */
async function getPasteRules() {
  if (!pasteRulesPromise) {
    pasteRulesPromise = (async () => {
      try {
        const response = await fetch(api.runtime.getURL("rules.json"));
        if (!response.ok) throw new Error("Unable to load clipboard safety rules");
        return await response.json();
      } catch (err) {
        pasteRulesPromise = null;
        throw err;
      }
    })();
  }
  return pasteRulesPromise;
}

/**
 * Strictly validates that a URL belongs to an HTTPS Azure Bastion host (`*.bastion.azure.com`).
 * Uses `URL` hostname parsing rather than substring `.includes()` to prevent domain spoofing.
 */
function isBastionUrl(url) {
  if (!url) return false;
  try {
    const { protocol, hostname } = new URL(url);
    return (
      protocol === "https:" &&
      (hostname === "bastion.azure.com" || hostname.endsWith(".bastion.azure.com"))
    );
  } catch {
    return false;
  }
}

/**
 * Queries the content script in `tabId` to check:
 *  - `ready`: whether a Bastion session frame (standalone tab or embedded iframe) is active.
 *  - `busy`: whether CopyType is currently counting down or streaming keystrokes.
 */
async function pingBastionTab(tabId) {
  try {
    const res = await api.tabs.sendMessage(tabId, { action: "PING_BASTION" });
    return {
      ready: Boolean(res && res.ready),
      busy: Boolean(res && res.busy)
    };
  } catch {
    // Content script is not injected on non-Bastion tabs or tabs still loading.
    return { ready: false, busy: false };
  }
}

/**
 * Renders a high-visibility red "STOP" badge while keystrokes or Quick-Fire countdown are active.
 */
async function setStopBadge(tabId) {
  try {
    await api.action.setBadgeText({ tabId, text: "STOP" });
    await api.action.setBadgeBackgroundColor({ tabId, color: "#ef4444" });
  } catch {
    // Ignore restricted system pages or tabs closed mid-update.
  }
}

/**
 * Synchronizes the extension toolbar badge for `tabId`:
 *  - Non-Bastion tab -> empty badge (extension stays completely dormant)
 *  - Actively typing -> red "STOP"
 *  - Quick-Fire mode -> blue "⚡"
 *  - Standard mode   -> green "ON"
 *
 * @param {number} tabId
 * @param {boolean|null} forceBusy Optional override when content script just reported state change.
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

    const settings = await api.storage.sync.get(DEFAULT_SETTINGS);
    if (settings.quickFire) {
      await api.action.setBadgeText({ tabId, text: "⚡" });
      await api.action.setBadgeBackgroundColor({ tabId, color: "#0284c7" });
    } else {
      await api.action.setBadgeText({ tabId, text: "ON" });
      await api.action.setBadgeBackgroundColor({ tabId, color: "#10b981" });
    }
  } catch {
    // Ignore restricted browser pages (chrome://, edge://, about:).
  }
}

/**
 * Rebuilds right-click menu items on the toolbar extension icon.
 */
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

// --- Lifecycle & Tab Event Listeners (registered synchronously at top level for MV3) ---

api.runtime.onInstalled.addListener(async () => {
  // Preserve any existing user settings while backfilling newly added default keys.
  const existing = await api.storage.sync.get(null);
  await api.storage.sync.set({ ...DEFAULT_SETTINGS, ...existing });
  await setupContextMenus();

  // Hot-swap content scripts on already-open top-level Bastion tabs after an extension update/reload.
  // Note: We target only the top frame (`target: { tabId }`, NOT `allFrames: true`) so Chrome does not
  // attempt to inject into sandboxed or `about:blank` subframes and log script-fetch errors.
  const openTabs = await api.tabs.query({
    url: ["https://*.bastion.azure.com/*"]
  });

  for (const tab of openTabs) {
    if (!tab.id || !isBastionUrl(tab.url)) continue;
    try {
      await api.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          const oldHost = document.getElementById("copytype-bastion-host");
          if (oldHost) oldHost.remove();
          window.__COPYTYPE_BASTION_READY__ = false;
        }
      });
      await api.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["keymap.js", "content.js"]
      });
      await updateBadge(tab.id);
    } catch {
      // Ignore tabs that are mid-navigation or restricted.
    }
  }
});

api.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId === "open-settings") {
    await api.runtime.openOptionsPage();
  } else if (info.menuItemId === "open-help") {
    await api.tabs.create({ url: api.runtime.getURL("help.html") });
  }
});

api.tabs.onActivated.addListener(({ tabId }) => {
  updateBadge(tabId);
});

api.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "complete" || changeInfo.url) {
    updateBadge(tabId);
  }
});

api.storage.onChanged.addListener(async () => {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  if (tab && tab.id) await updateBadge(tab.id);
});

/**
 * Toolbar icon click handler:
 *  - Inactive on non-Bastion tabs.
 *  - If typing/countdown is active, acts immediately as a one-click emergency kill switch.
 *  - Otherwise triggers Quick-Fire typing or shows/hides the floating preview panel.
 */
api.action.onClicked.addListener(async (tab) => {
  if (!tab || !tab.id) return;
  const status = await pingBastionTab(tab.id);
  const valid = isBastionUrl(tab.url) || status.ready;
  if (!valid) return;

  if (status.busy) {
    try {
      await api.tabs.sendMessage(tab.id, { action: "STOP_TYPING" });
    } catch {
      // Ignore if tab closed
    }
    await updateBadge(tab.id, false);
    return;
  }

  const settings = await api.storage.sync.get(DEFAULT_SETTINGS);
  const action = settings.quickFire ? "QUICK_FIRE_TYPE" : "TOGGLE_PANEL";
  try {
    await api.tabs.sendMessage(tab.id, { action, settings });
  } catch {
    // Ignore if Bastion frame is still initializing
  }
});

/**
 * Handles IPC messages sent by `content.js`:
 *  - `OPEN_SETTINGS` / `OPEN_HELP`: Opens extension pages in a new browser tab.
 *  - `GET_PASTE_RULES`: Returns parsed `rules.json` rules for Paste Guard validation.
 *  - `BASTION_READY`: Refreshes the toolbar badge once a Bastion session frame initializes.
 *  - `TYPING_STATE_CHANGED`: Flips the toolbar badge between `STOP` and `ON` / `⚡`.
 *  - `BROADCAST_STOP`: Relays an emergency stop across all frames in the sender's tab.
 */
api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (!msg || !msg.action) {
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
      } catch {
        sendResponse({ ok: false });
      }
      return;
    }

    if (msg.action === "BASTION_READY" && sender?.tab?.id) {
      await updateBadge(sender.tab.id);
      sendResponse({ ok: true });
      return;
    }

    if (msg.action === "TYPING_STATE_CHANGED" && sender?.tab?.id) {
      await updateBadge(sender.tab.id, Boolean(msg.busy));
      sendResponse({ ok: true });
      return;
    }

    if (msg.action === "BROADCAST_STOP" && sender?.tab?.id) {
      try {
        await api.tabs.sendMessage(sender.tab.id, { action: "STOP_TYPING" });
      } catch {
        // Ignore if tab closed
      }
      await updateBadge(sender.tab.id, false);
      sendResponse({ ok: true });
      return;
    }

    sendResponse({ ok: false });
  })();

  // Returning `true` synchronously keeps the `sendResponse` channel open for the async IIFE above.
  return true;
});
