const api = typeof browser !== "undefined" ? browser : chrome;

const DEFAULT_SETTINGS = {
  typingDelayMs: 25,
  keyboardLayout: "us-intl",
  newlineMode: "linux-lf",
  autoShowPanel: true,
  quickFire: false,
  quickFireCountdownSec: 2,
  theme: "system"
};

let pasteRulesPromise = null;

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

async function pingBastionTab(tabId) {
  try {
    const res = await api.tabs.sendMessage(tabId, { action: "PING_BASTION" });
    return {
      ready: Boolean(res && res.ready),
      busy: Boolean(res && res.busy)
    };
  } catch {
    return { ready: false, busy: false };
  }
}

async function isBastionTab(tab) {
  if (!tab || !tab.id) return false;
  if (isBastionUrl(tab.url)) return true;
  const status = await pingBastionTab(tab.id);
  return status.ready;
}

async function setStopBadge(tabId) {
  try {
    await api.action.setBadgeText({ tabId, text: "STOP" });
    await api.action.setBadgeBackgroundColor({ tabId, color: "#ef4444" });
  } catch {
    // Ignore restricted or closed tabs
  }
}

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
    // Ignore restricted system pages (chrome://, edge://, about:)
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

api.runtime.onInstalled.addListener(async () => {
  const existing = await api.storage.sync.get(null);
  await api.storage.sync.set({ ...DEFAULT_SETTINGS, ...existing });
  await setupContextMenus();

  // Replace old content scripts in already-open Bastion tabs on extension reload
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
      // Ignore tabs that are still navigating or cannot be scripted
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

api.action.onClicked.addListener(async (tab) => {
  if (!tab || !tab.id) return;
  const status = await pingBastionTab(tab.id);
  const valid = isBastionUrl(tab.url) || status.ready;
  if (!valid) return;

  // Clicking the toolbar icon while typing or counting down always acts as an emergency STOP
  if (status.busy) {
    try {
      await api.tabs.sendMessage(tab.id, { action: "STOP_TYPING" });
    } catch {
      // Ignore message error
    }
    await updateBadge(tab.id, false);
    return;
  }

  const settings = await api.storage.sync.get(DEFAULT_SETTINGS);
  const action = settings.quickFire ? "QUICK_FIRE_TYPE" : "TOGGLE_PANEL";
  try {
    await api.tabs.sendMessage(tab.id, { action, settings });
  } catch {
    // Ignore if frame is still initializing
  }
});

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
        // Ignore
      }
      await updateBadge(sender.tab.id, false);
      sendResponse({ ok: true });
      return;
    }

    sendResponse({ ok: false });
  })();
  return true;
});
