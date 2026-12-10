const api = typeof browser !== "undefined" ? browser : chrome;

const typingDelayMs = document.getElementById("typingDelayMs");
const delayLabel = document.getElementById("delayLabel");
const keyboardLayout = document.getElementById("keyboardLayout");
const newlineMode = document.getElementById("newlineMode");
const themeSelect = document.getElementById("themeSelect");
const optThemeSystem = document.getElementById("optThemeSystem");
const autoShowPanel = document.getElementById("autoShowPanel");
const autoShowRow = document.getElementById("autoShowRow");
const quickFire = document.getElementById("quickFire");
const quickFireCountdownSec = document.getElementById("quickFireCountdownSec");
const countdownRow = document.getElementById("countdownRow");
const status = document.getElementById("status");

let statusTimer = null;

function showStatus(msg) {
  if (statusTimer) clearTimeout(statusTimer);
  status.textContent = msg;
  statusTimer = setTimeout(() => {
    status.textContent = "";
    statusTimer = null;
  }, 2400);
}

function updateSystemThemeOptionLabel() {
  if (!optThemeSystem) return;
  const sys = window.CopyTypeTheme?.getSystemScheme?.() || "dark";
  const label = sys === "dark" ? "Dark" : "Light";
  optThemeSystem.textContent = `System (Currently ${label})`;
}

function syncSliderUI() {
  const val = typingDelayMs.value;
  delayLabel.textContent = `${val} ms`;
  typingDelayMs.setAttribute("aria-valuetext", `${val} milliseconds`);
  typingDelayMs.style.setProperty("--attr-min", typingDelayMs.min || 0);
  typingDelayMs.style.setProperty("--attr-max", typingDelayMs.max || 100);
  typingDelayMs.style.setProperty("--control-value", val);
}

function syncConditionalRows() {
  const isQuickFire = quickFire.checked;
  if (countdownRow) countdownRow.classList.toggle("row-disabled", !isQuickFire);
  quickFireCountdownSec.disabled = !isQuickFire;
}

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

async function load() {
  updateSystemThemeOptionLabel();

  const settings = await api.storage.sync.get({
    typingDelayMs: 25,
    keyboardLayout: "us-intl",
    newlineMode: "linux-lf",
    theme: "system",
    autoShowPanel: true,
    quickFire: false,
    quickFireCountdownSec: 2
  });

  typingDelayMs.value = settings.typingDelayMs;
  syncSliderUI();
  keyboardLayout.value = settings.keyboardLayout;
  newlineMode.value = settings.newlineMode;
  themeSelect.value = settings.theme || "system";
  window.CopyTypeTheme?.applyThemeToDocument?.(themeSelect.value);
  autoShowPanel.checked = settings.autoShowPanel;
  quickFire.checked = settings.quickFire;
  quickFireCountdownSec.value = settings.quickFireCountdownSec;
  syncConditionalRows();
}

try {
  window.matchMedia?.("(prefers-color-scheme: dark)")?.addEventListener?.("change", () => {
    updateSystemThemeOptionLabel();
  });
} catch {
  // Ignore if matchMedia change listener is unavailable
}

typingDelayMs.addEventListener("input", syncSliderUI);
typingDelayMs.addEventListener("change", () => persistSettings());
keyboardLayout.addEventListener("change", () => persistSettings());
newlineMode.addEventListener("change", () => persistSettings());
themeSelect.addEventListener("change", () => persistSettings());
autoShowPanel.addEventListener("change", () => persistSettings());
quickFire.addEventListener("change", () => {
  syncConditionalRows();
  persistSettings();
});
quickFireCountdownSec.addEventListener("change", () => persistSettings());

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
