/**
 * theme.js — Shared FOUC-Free Light / Dark / System Theme Controller
 *
 * Loaded synchronously in `<head>` of extension pages (`options.html` and `help.html`).
 *
 * Why it uses both `localStorage` and `storage.sync`:
 *  - Manifest V3 CSP forbids inline `<script>` tags in HTML, and `chrome.storage.sync.get()` is
 *    asynchronous (which would cause a brief white/dark flash on load).
 *  - By mirroring the active override into extension `localStorage`, this external `<head>` script
 *    updates `<meta name="color-scheme">` and `<html data-theme="...">` synchronously BEFORE `<body>`
 *    renders, eliminating Flash of Un-themed Content (FOUC), while keeping all tabs and Bastion
 *    sessions synchronized via `storage.sync`.
 */
(() => {
  const api = typeof browser !== "undefined" ? browser : chrome;
  const STORAGE_KEY = "copytype-theme";
  const VALID_THEMES = new Set(["system", "light", "dark"]);

  function normalizeTheme(value) {
    return VALID_THEMES.has(value) ? value : "system";
  }

  /**
   * Reads the user's current OS/browser color-scheme preference (`"dark"` or `"light"`).
   */
  function getSystemScheme() {
    try {
      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    } catch {
      return "dark";
    }
  }

  /**
   * Resolves `"system"` into the currently rendered scheme (`"light"` or `"dark"`).
   */
  function resolveEffectiveScheme(theme) {
    const normalized = normalizeTheme(theme);
    return normalized === "system" ? getSystemScheme() : normalized;
  }

  /**
   * Applies the theme to `<meta name="color-scheme">`, `<html data-theme="...">`, and `localStorage`:
   *  - `"system"` removes `data-theme` and sets `<meta content="light dark">` so CSS follows OS mode.
   *  - `"light"` / `"dark"` pins both native browser controls (scrollbars, inputs) and CSS variables.
   */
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

  /**
   * Smart 2-state toggle calculation:
   * Flips to the opposite of what is *currently rendered* on screen. If that target matches the
   * current OS preference, returns `"system"` instead of pinning so automatic OS day/night
   * switching continues to work seamlessly.
   */
  function computeToggledTheme(currentTheme) {
    const rendered = resolveEffectiveScheme(currentTheme);
    const target = rendered === "dark" ? "light" : "dark";
    return target === getSystemScheme() ? "system" : target;
  }

  // 1. Apply cached theme synchronously before `<body>` first paints (prevents FOUC).
  try {
    const cached = localStorage.getItem(STORAGE_KEY);
    applyThemeToDocument(cached || "system");
  } catch {
    applyThemeToDocument("system");
  }

  // 2. Reconcile with `storage.sync` and subscribe to live cross-tab updates.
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

  /**
   * Updates the optional header toggle button (`#btnPageTheme` on `help.html`) to show the
   * action that clicking it will perform.
   */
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

  // Wire up optional page header buttons (`#btnPageTheme` and `#btnPageSettings`) once DOM loads.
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
    // Ignore environments without matchMedia change listener
  }

  // Expose helper API for `options.js`.
  window.CopyTypeTheme = {
    normalizeTheme,
    getSystemScheme,
    resolveEffectiveScheme,
    applyThemeToDocument,
    computeToggledTheme
  };
})();
