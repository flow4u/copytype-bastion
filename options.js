/**
 * options.js — Controller for the CopyType Bastion Settings Page (`options.html`)
 *
 * Responsibilities:
 *  - Hydrate all form controls from `storage.sync` on page open.
 *  - Keep the custom range slider fill (`--control-value`) and accessible `aria-valuetext` synced.
 *  - Auto-save changes immediately to `storage.sync` so users never lose edits when closing the tab.
 *  - Run cross-browser keyboard layout detection (`BastionKeymap.detectSystemLayoutDetailed()`).
 */
const api = typeof browser !== "undefined" ? browser : chrome;

// Form control references
const typingDelayMs = document.getElementById("typingDelayMs");
const delayLabel = document.getElementById("delayLabel");
const keyboardLayout = document.getElementById("keyboardLayout");
const newlineMode = document.getElementById("newlineMode");
const newlineModeDesc = document.getElementById("newlineModeDesc");
const themeSelect = document.getElementById("themeSelect");

// Live contextual guidance explaining why each Multi-Line / Shell mode exists and when to use it.
const SHELL_MODE_GUIDANCE = {
  "linux-lf":
    "Presses Enter after each line. Best for running sequential bash/zsh commands.",
  "linux-bracketed":
    "Wraps multi-line blocks in ESC [200~...201~ paste markers so vim, nano, and modern shells paste cleanly without staircase indenting or early execution (terminal only).",
  "windows-crlf":
    "Sends Windows Enter (CRLF) with extra RDP console settle pacing for PowerShell, CMD, and Notepad.",
  "soft-shift-enter":
    "Sends Shift+Enter to insert line breaks WITHOUT submitting early—ideal for PowerShell PSReadLine, RStudio, Jupyter, Python REPLs, or chat boxes."
};

function syncShellModeGuidance() {
  const tip = SHELL_MODE_GUIDANCE[newlineMode.value];
  if (!tip) return;
  newlineMode.title = tip;
  if (newlineModeDesc) newlineModeDesc.textContent = tip;
}
const optThemeSystem = document.getElementById("optThemeSystem");
const autoShowPanel = document.getElementById("autoShowPanel");
const quickFire = document.getElementById("quickFire");
const quickFireCountdownSec = document.getElementById("quickFireCountdownSec");
const countdownRow = document.getElementById("countdownRow");
const status = document.getElementById("status");

let statusTimer = null;

/**
 * Displays a temporary confirmation message (e.g., "✓ Saved") in the bottom bar.
 */
function showStatus(msg) {
  if (statusTimer) clearTimeout(statusTimer);
  status.textContent = msg;
  statusTimer = setTimeout(() => {
    status.textContent = "";
    statusTimer = null;
  }, 2400);
}

/**
 * Shows the active OS scheme inside the "System" dropdown option (e.g., "System (Currently Dark)")
 * so users immediately know what "System" resolves to right now.
 */
function updateSystemThemeOptionLabel() {
  if (!optThemeSystem) return;
  const sys = window.CopyTypeTheme?.getSystemScheme?.() || "dark";
  const label = sys === "dark" ? "Dark" : "Light";
  optThemeSystem.textContent = `System (Currently ${label})`;
}

/**
 * Updates the visible "25 ms" label, screen-reader `aria-valuetext`, and CSS custom properties
 * (`--control-value`, `--attr-min`, `--attr-max`) that drive the WebKit/Blink active slider fill.
 */
function syncSliderUI() {
  const val = typingDelayMs.value;
  delayLabel.textContent = `${val} ms`;
  typingDelayMs.setAttribute("aria-valuetext", `${val} milliseconds`);
  typingDelayMs.style.setProperty("--attr-min", typingDelayMs.min || 0);
  typingDelayMs.style.setProperty("--attr-max", typingDelayMs.max || 100);
  typingDelayMs.style.setProperty("--control-value", val);
}

/**
 * Visually dims and disables the "Quick-Fire Countdown" input when Quick-Fire Mode is turned off.
 * Note: "Auto-open preview panel" remains enabled regardless of Quick-Fire Mode so users can use both.
 */
function syncConditionalRows() {
  const isQuickFire = quickFire.checked;
  if (countdownRow) countdownRow.classList.toggle("row-disabled", !isQuickFire);
  quickFireCountdownSec.disabled = !isQuickFire;
}

/**
 * Validates form inputs, updates the page theme immediately, and saves all preferences to `storage.sync`.
 * Active Bastion tabs listen to `storage.onChanged` and apply these updates in real time.
 */
async function persistSettings(customMessage = "✓ Saved") {
  const clampedCountdown = Math.max(0, Math.min(10, Number(quickFireCountdownSec.value) || 0));
  quickFireCountdownSec.value = clampedCountdown;

  const next = {
    typingDelayMs: Number(typingDelayMs.value),
    keyboardLayout: keyboardLayout.value,
    newlineMode: newlineMode.value,
    theme: themeSelect.value,
    autoShowPanel: autoShowPanel.checked,
    quickFire: quickFire.checked,
    quickFireCountdownSec: clampedCountdown
  };

  window.CopyTypeTheme?.applyThemeToDocument?.(next.theme);
  await api.storage.sync.set(next);
  showStatus(customMessage);
}

/**
 * Loads saved settings (falling back to defaults) and initializes UI state.
 */
async function load() {
  updateSystemThemeOptionLabel();

  const settings = await api.storage.sync.get({
    typingDelayMs: 25,
    keyboardLayout: "us-intl",
    newlineMode: "windows-crlf",
    theme: "system",
    autoShowPanel: true,
    quickFire: false,
    quickFireCountdownSec: 2
  });

  typingDelayMs.value = settings.typingDelayMs;
  syncSliderUI();
  keyboardLayout.value = settings.keyboardLayout;
  newlineMode.value = settings.newlineMode;
  syncShellModeGuidance();
  themeSelect.value = settings.theme || "system";
  window.CopyTypeTheme?.applyThemeToDocument?.(themeSelect.value);
  autoShowPanel.checked = settings.autoShowPanel;
  quickFire.checked = settings.quickFire;
  quickFireCountdownSec.value = settings.quickFireCountdownSec;
  syncConditionalRows();
}

// Keep the "System (Currently ...)" label updated if the OS switches between day/night themes.
try {
  window.matchMedia?.("(prefers-color-scheme: dark)")?.addEventListener?.("change", () => {
    updateSystemThemeOptionLabel();
  });
} catch {
  // Ignore if matchMedia change listener is unavailable
}

// Update slider visual fill continuously on `input`, and persist to `storage.sync` on `change`
// (saving on `change` avoids exceeding Chrome's `MAX_WRITE_OPERATIONS_PER_MINUTE` quota while dragging).
typingDelayMs.addEventListener("input", syncSliderUI);
typingDelayMs.addEventListener("change", () => persistSettings());
keyboardLayout.addEventListener("change", () => persistSettings());
newlineMode.addEventListener("change", () => {
  syncShellModeGuidance();
  persistSettings();
});
themeSelect.addEventListener("change", () => persistSettings());
autoShowPanel.addEventListener("change", () => persistSettings());
quickFire.addEventListener("change", () => {
  syncConditionalRows();
  persistSettings();
});
quickFireCountdownSec.addEventListener("change", () => persistSettings());

// Auto-Detect button: uses Web Keyboard API scancode probes in Chromium, or locale fallback in Firefox.
document.getElementById("btnAutoDetect").addEventListener("click", async () => {
  const { layout, source } = await window.BastionKeymap.detectSystemLayoutDetailed();
  keyboardLayout.value = layout;
  const label = layout.toUpperCase();
  const msg =
    source === "hardware"
      ? `✓ Detected keyboard: ${label}`
      : source === "locale"
        ? `✓ Matched language: ${label} (verify)`
        : `✓ Defaulted to ${label}`;
  await persistSettings(msg);
});

document.getElementById("btnSave").addEventListener("click", () => {
  persistSettings("✓ Settings saved!");
});

document.getElementById("btnOpenHelp").addEventListener("click", () => {
  api.tabs.create({ url: api.runtime.getURL("help.html") });
});

load();
