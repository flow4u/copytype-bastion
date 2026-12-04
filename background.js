const api = typeof browser !== "undefined" ? browser : chrome;

const DEFAULT_SETTINGS = {
  typingDelayMs: 25,
  keyboardLayout: "us-intl",
  newlineMode: "linux-lf",
  autoShowPanel: true,
  quickFire: false,
  quickFireCountdownSec: 2
};

async function isBastionTab(tab) {
  if (!tab || !tab.id || !tab.url) return false;
  if (tab.url.includes("bastion.azure.com")) return true;

  if (tab.url.includes("portal.azure.com")) {
    try {
      const results = await api.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        func: () => Boolean(window.__COPYTYPE_BASTION_READY__)
      });
      return results.some((r) => r.result === true);
    } catch {
      return false;
    }
  }
  return false;
}

async function updateBadge(tabId) {
  try {
    const tab = await api.tabs.get(tabId);
    const valid = await isBastionTab(tab);
    const settings = await api.storage.sync.get(DEFAULT_SETTINGS);

    if (!valid) {
      await api.action.setBadgeText({ tabId, text: "" });
      return;
    }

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

api.runtime.onInstalled.addListener(async () => {
  const existing = await api.storage.sync.get(null);
  await api.storage.sync.set({ ...DEFAULT_SETTINGS, ...existing });

  api.contextMenus.removeAll(() => {
    api.contextMenus.create({
      id: "open-settings",
      title: "CopyType Bastion Settings",
      contexts: ["action"]
    });
    api.contextMenus.create({
      id: "open-help",
      title: "Help & User Guide",
      contexts: ["action"]
    });
  });

  // Automatically replace old content scripts in open Bastion tabs on extension reload
  const openTabs = await api.tabs.query({
    url: ["https://*.bastion.azure.com/*", "https://portal.azure.com/*"]
  });

  for (const tab of openTabs) {
    try {
      await api.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        func: () => {
          const oldHost = document.getElementById("copytype-bastion-host");
          if (oldHost) oldHost.remove();
          window.__COPYTYPE_BASTION_READY__ = false;
        }
      });
      await api.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        files: ["keymap.js", "content.js"]
      });
      updateBadge(tab.id);
    } catch {
      // Ignore frames that cannot be scripted
    }
  }
});

api.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === "open-settings") {
    api.runtime.openOptionsPage();
  } else if (info.menuItemId === "open-help") {
    api.tabs.create({ url: api.runtime.getURL("help.html") });
  }
});

api.tabs.onActivated.addListener(({ tabId }) => updateBadge(tabId));
api.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === "complete" || changeInfo.url) {
    updateBadge(tabId);
  }
});

api.storage.onChanged.addListener(async () => {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  if (tab) updateBadge(tab.id);
});

api.action.onClicked.addListener(async (tab) => {
  const valid = await isBastionTab(tab);
  if (!valid) return;

  const settings = await api.storage.sync.get(DEFAULT_SETTINGS);
  if (settings.quickFire) {
    api.tabs.sendMessage(tab.id, { action: "QUICK_FIRE_TYPE", settings }).catch(() => {});
  } else {
    api.tabs.sendMessage(tab.id, { action: "TOGGLE_PANEL", settings }).catch(() => {});
  }
});

api.runtime.onMessage.addListener((msg) => {
  if (msg.action === "OPEN_SETTINGS") {
    api.runtime.openOptionsPage();
  } else if (msg.action === "OPEN_HELP") {
    api.tabs.create({ url: api.runtime.getURL("help.html") });
  }
});