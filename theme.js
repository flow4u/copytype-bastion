// Shared FOUC-free Light / Dark / System theme controller for extension pages (Settings & Help)
(() => {
  const api = typeof browser !== "undefined" ? browser : chrome;
  const STORAGE_KEY = "copytype-theme";
  const VALID_THEMES = new Set(["system", "light", "dark"]);

  function normalizeTheme(value) {
    return VALID_THEMES.has(value) ? value : "system";
  }

  function getSystemScheme() {
    try {
      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    } catch {
      return "dark";
    }
  }

  function resolveEffectiveScheme(theme) {
    const normalized = normalizeTheme(theme);
    return normalized === "system" ? getSystemScheme() : normalized;
  }

  function applyThemeToDocument(theme) {
    const normalized = normalizeTheme(theme);
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) {
      meta.content = normalized === "system" ? "light dark" : normalized;
    }

    if (normalized === "system") {
      delete document.documentElement.dataset.theme;
    } else {
      document.documentElement.dataset.theme = normalized;
    }

    try {
      if (normalized === "system") {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, normalized);
      }
    } catch {
      // Ignore restricted storage contexts
    }
  }

  // Compute next theme for a 2-state comfort toggle (reverts to "system" when matching OS preference)
  function computeToggledTheme(currentTheme) {
    const rendered = resolveEffectiveScheme(currentTheme);
    const target = rendered === "dark" ? "light" : "dark";
    return target === getSystemScheme() ? "system" : target;
  }

  // Apply cached local theme synchronously before first paint to avoid FOUC
  try {
    const cached = localStorage.getItem(STORAGE_KEY);
    applyThemeToDocument(cached || "system");
  } catch {
    applyThemeToDocument("system");
  }

  // Keep synchronized with chrome.storage.sync across extension pages & Bastion tabs
  if (api?.storage?.sync) {
    (async () => {
      try {
        const res = await api.storage.sync.get({ theme: "system" });
        applyThemeToDocument(res?.theme);
      } catch {
        // Ignore storage errors
      }
    })();

    api.storage.onChanged?.addListener((changes, area) => {
      if (area === "sync" && changes.theme) {
        applyThemeToDocument(changes.theme.newValue);
      }
    });
  }

  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY) {
      applyThemeToDocument(e.newValue || "system");
    }
  });

  function syncPageThemeButton() {
    const btn = document.getElementById("btnPageTheme");
    if (!btn) return;
    const current = document.documentElement.dataset.theme || "system";
    const effective = resolveEffectiveScheme(current);
    if (effective === "dark") {
      btn.textContent = "☀ Light";
      btn.title = "Switch to light theme";
    } else {
      btn.textContent = "☾ Dark";
      btn.title = "Switch to dark theme";
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    const btn = document.getElementById("btnPageTheme");
    if (btn) {
      syncPageThemeButton();
      btn.addEventListener("click", async () => {
        const current = document.documentElement.dataset.theme || "system";
        const next = computeToggledTheme(current);
        applyThemeToDocument(next);
        syncPageThemeButton();
        if (api?.storage?.sync) {
          try {
            await api.storage.sync.set({ theme: next });
          } catch {
            // Ignore storage errors
          }
        }
      });
    }

    const btnSettings = document.getElementById("btnPageSettings");
    if (btnSettings && api?.runtime?.openOptionsPage) {
      btnSettings.addEventListener("click", () => {
        api.runtime.openOptionsPage();
      });
    }
  });

  try {
    window.matchMedia?.("(prefers-color-scheme: dark)")?.addEventListener?.("change", syncPageThemeButton);
  } catch {
    // Ignore
  }

  window.CopyTypeTheme = {
    normalizeTheme,
    getSystemScheme,
    resolveEffectiveScheme,
    applyThemeToDocument,
    computeToggledTheme
  };
})();
