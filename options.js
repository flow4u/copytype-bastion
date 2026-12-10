const api = typeof browser !== "undefined" ? browser : chrome;

const typingDelayMs = document.getElementById("typingDelayMs");
const delayLabel = document.getElementById("delayLabel");
const keyboardLayout = document.getElementById("keyboardLayout");
const newlineMode = document.getElementById("newlineMode");
const autoShowPanel = document.getElementById("autoShowPanel");
const quickFire = document.getElementById("quickFire");
const quickFireCountdownSec = document.getElementById("quickFireCountdownSec");
const status = document.getElementById("status");

function syncSliderUI() {
  const val = typingDelayMs.value;
  delayLabel.textContent = `${val} ms`;
  typingDelayMs.setAttribute("aria-valuetext", `${val} milliseconds`);
  typingDelayMs.style.setProperty("--attr-min", typingDelayMs.min || 0);
  typingDelayMs.style.setProperty("--attr-max", typingDelayMs.max || 100);
  typingDelayMs.style.setProperty("--control-value", val);
}

async function load() {
  const settings = await api.storage.sync.get({
    typingDelayMs: 25,
    keyboardLayout: "us-intl",
    newlineMode: "linux-lf",
    autoShowPanel: true,
    quickFire: false,
    quickFireCountdownSec: 2
  });

  typingDelayMs.value = settings.typingDelayMs;
  syncSliderUI();
  keyboardLayout.value = settings.keyboardLayout;
  newlineMode.value = settings.newlineMode;
  autoShowPanel.checked = settings.autoShowPanel;
  quickFire.checked = settings.quickFire;
  quickFireCountdownSec.value = settings.quickFireCountdownSec;
}

typingDelayMs.addEventListener("input", syncSliderUI);

document.getElementById("btnAutoDetect").addEventListener("click", async () => {
  const detected = await window.BastionKeymap.detectSystemLayout();
  keyboardLayout.value = detected;
  status.textContent = `Detected: ${detected.toUpperCase()}`;
  setTimeout(() => (status.textContent = ""), 2500);
});

document.getElementById("btnSave").addEventListener("click", async () => {
  await api.storage.sync.set({
    typingDelayMs: Number(typingDelayMs.value),
    keyboardLayout: keyboardLayout.value,
    newlineMode: newlineMode.value,
    autoShowPanel: autoShowPanel.checked,
    quickFire: quickFire.checked,
    quickFireCountdownSec: Number(quickFireCountdownSec.value)
  });
  status.textContent = "Settings saved!";
  setTimeout(() => (status.textContent = ""), 2500);
});

document.getElementById("btnOpenHelp").addEventListener("click", () => {
  api.tabs.create({ url: api.runtime.getURL("help.html") });
});

load();