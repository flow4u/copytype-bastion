(() => {
  const api = typeof browser !== "undefined" ? browser : chrome;

  function isBastionFrame() {
    if (window.location.hostname.includes("bastion.azure.com")) return true;
    const canvas = document.querySelector("canvas");
    const guac = document.querySelector("[class*='guac'], [id*='guac'], [class*='bastion']");
    return Boolean(canvas && guac);
  }

  if (!isBastionFrame()) return;
  if (window.__COPYTYPE_BASTION_READY__) return;
  window.__COPYTYPE_BASTION_READY__ = true;

  const DEFAULT_SETTINGS = {
    typingDelayMs: 25,
    keyboardLayout: "us-intl",
    newlineMode: "linux-lf",
    autoShowPanel: true,
    quickFire: false,
    quickFireCountdownSec: 2
  };

  let settings = { ...DEFAULT_SETTINGS };
  let abortFlag = false;
  let isTyping = false;
  let panelVisible = false;
  let panelMinimized = false;
  let lastFocusedTarget = null;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function isContextValid() {
    try {
      return Boolean(typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id);
    } catch {
      return false;
    }
  }

  function safeSendMessage(payload) {
    if (!isContextValid()) return;
    try {
      const res = api.runtime.sendMessage(payload);
      if (res && typeof res.catch === "function") res.catch(() => {});
    } catch {
      // Context invalidated
    }
  }

  function safeStorageSet(obj) {
    if (!isContextValid()) return;
    try {
      const res = api.storage.sync.set(obj);
      if (res && typeof res.catch === "function") res.catch(() => {});
    } catch {
      // Context invalidated
    }
  }

  // Track last focused Bastion canvas/input so clicking the panel doesn't lose VM cursor focus
  document.addEventListener(
    "focusin",
    (e) => {
      if (e.target && e.target.id !== "copytype-bastion-host") {
        lastFocusedTarget = e.target;
      }
    },
    true
  );

  function getTargetElement() {
    if (lastFocusedTarget && document.contains(lastFocusedTarget)) {
      return lastFocusedTarget;
    }
    return (
      document.querySelector("textarea[class*='clipboard'], textarea[aria-hidden='true']") ||
      document.querySelector("canvas") ||
      document.body
    );
  }

  function dispatchKey(target, type, keySpec) {
    const keyCode = keySpec.keyCode || (keySpec.key.length === 1 ? keySpec.key.charCodeAt(0) : 0);
    const evt = new KeyboardEvent(type, {
      key: keySpec.key,
      code: keySpec.code || "",
      keyCode,
      which: keyCode,
      charCode: type === "keypress" ? keyCode : 0,
      shiftKey: Boolean(keySpec.shift),
      ctrlKey: Boolean(keySpec.ctrl),
      altKey: Boolean(keySpec.alt),
      metaKey: false,
      modifierAltGraph: Boolean(keySpec.altGr),
      bubbles: true,
      cancelable: true,
      composed: true
    });
    target.dispatchEvent(evt);
  }

  async function typeSingleKey(target, keySpec, delayMs) {
    if (keySpec.shift) dispatchKey(target, "keydown", { key: "Shift", code: "ShiftLeft", keyCode: 16, shift: true });
    if (keySpec.altGr) dispatchKey(target, "keydown", { key: "AltGraph", code: "AltRight", keyCode: 225, altGr: true });

    dispatchKey(target, "keydown", keySpec);
    if (keySpec.key.length === 1 || keySpec.key === "Enter" || keySpec.key === "Tab") {
      dispatchKey(target, "keypress", keySpec);
    }

    if ((target.tagName === "TEXTAREA" || target.tagName === "INPUT") && keySpec.key.length === 1) {
      target.value += keySpec.key;
      target.dispatchEvent(new InputEvent("input", { data: keySpec.key, inputType: "insertText", bubbles: true }));
    }

    if (delayMs > 3) {
      await sleep(Math.floor(delayMs / 3));
    }

    dispatchKey(target, "keyup", keySpec);

    if (keySpec.altGr) dispatchKey(target, "keyup", { key: "AltGraph", code: "AltRight", keyCode: 225 });
    if (keySpec.shift) dispatchKey(target, "keyup", { key: "Shift", code: "ShiftLeft", keyCode: 16 });
  }

  async function sendEnter(target, mode, delayMs) {
    if (mode === "soft-shift-enter") {
      await typeSingleKey(target, { key: "Enter", code: "Enter", keyCode: 13, shift: true }, delayMs);
    } else {
      await typeSingleKey(target, { key: "Enter", code: "Enter", keyCode: 13 }, delayMs);
    }
  }

  // --- Floating Shadow DOM UI ---
  const host = document.createElement("div");
  host.id = "copytype-bastion-host";
  Object.assign(host.style, {
    position: "fixed",
    bottom: "20px",
    right: "20px",
    zIndex: "2147483647",
    display: "none"
  });
  document.body.appendChild(host);

  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host {
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 13px;
        color: #f8fafc;
      }
      * { box-sizing: border-box; margin: 0; padding: 0; }

      .panel {
        width: 360px;
        background: rgba(15, 23, 42, 0.96);
        backdrop-filter: blur(10px);
        border: 1px solid #334155;
        border-radius: 12px;
        box-shadow: 0 18px 40px rgba(0, 0, 0, 0.55);
        overflow: hidden;
      }

      .header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 10px 12px;
        background: #1e293b;
        border-bottom: 1px solid #334155;
        cursor: grab;
        user-select: none;
      }
      .header:active { cursor: grabbing; }

      .title-group {
        display: flex;
        align-items: center;
        gap: 6px;
        font-weight: 700;
        font-size: 13px;
      }
      .dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #10b981;
        box-shadow: 0 0 8px #10b981;
      }
      .beta {
        font-size: 10px;
        color: #38bdf8;
        background: rgba(56, 189, 248, 0.14);
        border: 1px solid rgba(56, 189, 248, 0.3);
        padding: 1px 6px;
        border-radius: 999px;
      }

      .win-controls { display: flex; gap: 4px; }
      .win-btn {
        background: transparent;
        border: 1px solid transparent;
        color: #94a3b8;
        border-radius: 5px;
        padding: 2px 7px;
        font-size: 12px;
        cursor: pointer;
      }
      .win-btn:hover {
        background: #334155;
        color: #f8fafc;
      }

      .body { padding: 12px; }

      .grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
        margin-bottom: 10px;
      }

      label {
        display: block;
        font-size: 11px;
        color: #94a3b8;
        margin-bottom: 4px;
      }

      select, textarea {
        width: 100%;
        background: #1e293b;
        color: #f8fafc;
        border: 1px solid #334155;
        border-radius: 6px;
        padding: 6px 8px;
        font-size: 12px;
        outline: none;
      }
      select:focus, textarea:focus { border-color: #0ea5e9; }

      textarea {
        height: 115px;
        resize: vertical;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        line-height: 1.4;
        margin-bottom: 8px;
      }

      .progress-wrap {
        display: none;
        margin-bottom: 10px;
      }
      .progress-bar-bg {
        width: 100%;
        height: 6px;
        background: #1e293b;
        border-radius: 999px;
        overflow: hidden;
        margin-bottom: 4px;
      }
      .progress-bar-fill {
        height: 100%;
        width: 0%;
        background: linear-gradient(90deg, #0ea5e9, #34d399);
        transition: width 0.1s linear;
      }
      .progress-text {
        display: flex;
        justify-content: space-between;
        font-size: 11px;
        color: #38bdf8;
      }

      .meta {
        display: flex;
        justify-content: space-between;
        font-size: 11px;
        color: #94a3b8;
        margin-bottom: 10px;
      }

      .actions { display: flex; gap: 8px; }
      button.btn {
        flex: 1;
        padding: 8px 10px;
        border: none;
        border-radius: 6px;
        font-weight: 600;
        font-size: 12px;
        cursor: pointer;
      }
      .btn-grab {
        background: #1e293b;
        color: #f8fafc;
        border: 1px solid #334155;
      }
      .btn-grab:hover { background: #273549; }
      .btn-type {
        background: #0ea5e9;
        color: #ffffff;
      }
      .btn-type:hover { background: #0284c7; }
      .btn-stop {
        background: #ef4444;
        color: #ffffff;
        display: none;
      }
      .btn-stop:hover { background: #dc2626; }

      .pill {
        display: none;
        align-items: center;
        gap: 8px;
        background: #0f172a;
        border: 1px solid #38bdf8;
        color: #f8fafc;
        padding: 8px 14px;
        border-radius: 999px;
        font-weight: 600;
        font-size: 12px;
        box-shadow: 0 10px 25px rgba(0, 0, 0, 0.45);
        cursor: pointer;
      }
      .pill:hover { background: #1e293b; }
    </style>

    <div class="panel" id="panelBox">
      <div class="header" id="dragHandle" title="Drag to move">
        <div class="title-group">
          <span class="dot"></span>
          <span>CopyType Bastion</span>
          <span class="beta">beta.2</span>
        </div>
        <div class="win-controls">
          <button class="win-btn" id="btnHelp" title="Help Guide">?</button>
          <button class="win-btn" id="btnSettings" title="Settings">⚙</button>
          <button class="win-btn" id="btnMinimize" title="Minimize to corner pill">–</button>
          <button class="win-btn" id="btnClose" title="Hide (Click toolbar icon to reopen)">×</button>
        </div>
      </div>

      <div class="body">
        <div class="grid">
          <div>
            <label for="newlineMode">Multi-line / Shell</label>
            <select id="newlineMode">
              <option value="linux-lf">Linux SSH (LF / Enter)</option>
              <option value="linux-bracketed">Linux SSH (Bracketed)</option>
              <option value="windows-crlf">Windows CMD / PS</option>
              <option value="soft-shift-enter">Soft (Shift+Enter)</option>
            </select>
          </div>
          <div>
            <label for="keyboardLayout">Keyboard Layout</label>
            <select id="keyboardLayout">
              <option value="us-intl">US International</option>
              <option value="us">US QWERTY</option>
              <option value="nl">Dutch (NL)</option>
              <option value="uk">United Kingdom</option>
              <option value="de">German (QWERTZ)</option>
              <option value="fr">French (AZERTY)</option>
              <option value="es">Spanish</option>
              <option value="nordic">Nordic</option>
            </select>
          </div>
        </div>

        <label for="previewText">Clipboard Preview (Editable)</label>
        <textarea id="previewText" placeholder="Click 'Grab Clipboard' or type here..."></textarea>

        <div class="progress-wrap" id="progressWrap">
          <div class="progress-bar-bg">
            <div class="progress-bar-fill" id="progressFill"></div>
          </div>
          <div class="progress-text">
            <span id="progressLabel">Typing...</span>
            <span id="progressPct">0%</span>
          </div>
        </div>

        <div class="meta">
          <span id="charCount">0 chars · 0 lines</span>
          <span id="speedBadge">Speed: 25ms</span>
        </div>

        <div class="actions">
          <button class="btn btn-grab" id="btnGrab">Grab Clipboard</button>
          <button class="btn btn-type" id="btnType">Copy-Type to VM</button>
          <button class="btn btn-stop" id="btnStop">Stop</button>
        </div>
      </div>
    </div>

    <div class="pill" id="miniPill" title="Restore CopyType Bastion">
      <span class="dot"></span>
      <span>CopyType Bastion</span>
    </div>
  `;

  const panelBox = shadow.getElementById("panelBox");
  const miniPill = shadow.getElementById("miniPill");
  const dragHandle = shadow.getElementById("dragHandle");
  const previewText = shadow.getElementById("previewText");
  const newlineMode = shadow.getElementById("newlineMode");
  const keyboardLayout = shadow.getElementById("keyboardLayout");
  const charCount = shadow.getElementById("charCount");
  const speedBadge = shadow.getElementById("speedBadge");
  const progressWrap = shadow.getElementById("progressWrap");
  const progressFill = shadow.getElementById("progressFill");
  const progressLabel = shadow.getElementById("progressLabel");
  const progressPct = shadow.getElementById("progressPct");
  const btnGrab = shadow.getElementById("btnGrab");
  const btnType = shadow.getElementById("btnType");
  const btnStop = shadow.getElementById("btnStop");

  let isDragging = false;
  let dragOffsetX = 0;
  let dragOffsetY = 0;

  dragHandle.addEventListener("mousedown", (e) => {
    if (e.target.tagName === "BUTTON") return;
    isDragging = true;
    const rect = host.getBoundingClientRect();
    dragOffsetX = e.clientX - rect.left;
    dragOffsetY = e.clientY - rect.top;
    host.style.right = "auto";
    host.style.bottom = "auto";
    host.style.left = `${rect.left}px`;
    host.style.top = `${rect.top}px`;
  });

  window.addEventListener("mousemove", (e) => {
    if (!isDragging) return;
    const x = Math.max(8, Math.min(window.innerWidth - host.offsetWidth - 8, e.clientX - dragOffsetX));
    const y = Math.max(8, Math.min(window.innerHeight - host.offsetHeight - 8, e.clientY - dragOffsetY));
    host.style.left = `${x}px`;
    host.style.top = `${y}px`;
  });

  window.addEventListener("mouseup", () => {
    isDragging = false;
  });

  function updateStats() {
    const val = previewText.value;
    const lines = val ? val.split(/\r?\n/).length : 0;
    charCount.textContent = `${val.length} chars · ${lines} line${lines === 1 ? "" : "s"}`;
  }

  async function grabClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (typeof text === "string") {
        previewText.value = text;
        updateStats();
      }
    } catch {
      // Clipboard read requires recent user gesture or page focus
    }
  }

  function showPanel(shouldGrab = true) {
    panelVisible = true;
    panelMinimized = false;
    host.style.display = "block";
    panelBox.style.display = "block";
    miniPill.style.display = "none";
    if (shouldGrab) grabClipboard();
  }

  function hidePanel() {
    panelVisible = false;
    host.style.display = "none";
  }

  function minimizePanel() {
    panelMinimized = true;
    panelBox.style.display = "none";
    miniPill.style.display = "flex";
  }

  function updateProgress(current, total) {
    const pct = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;
    progressFill.style.width = `${pct}%`;
    progressLabel.textContent = `Typing ${current} / ${total} chars`;
    progressPct.textContent = `${pct}%`;
  }

  async function startTyping(rawText, activeOptions) {
    if (isTyping || !rawText) return;
    isTyping = true;
    abortFlag = false;

    const target = getTargetElement();
    if (target && typeof target.focus === "function") target.focus();

    const delayMs = Number(activeOptions.typingDelayMs ?? 25);
    const layoutId = activeOptions.keyboardLayout || "us-intl";
    const newline = activeOptions.newlineMode || "linux-lf";
    const normalized = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const total = normalized.length;

    btnType.style.display = "none";
    btnStop.style.display = "block";
    progressWrap.style.display = "block";
    updateProgress(0, total);

    if (newline === "linux-bracketed" && normalized.includes("\n")) {
      await typeSingleKey(target, { key: "Escape", code: "Escape", keyCode: 27 }, delayMs);
      for (const seqChar of "[200~") {
        await typeSingleKey(target, window.BastionKeymap.resolveKey(seqChar, layoutId), delayMs);
      }
    }

    for (let i = 0; i < total; i++) {
      if (abortFlag) break;

      const ch = normalized[i];
      if (ch === "\n") {
        await sendEnter(target, newline, delayMs);
        await sleep(Math.max(5, delayMs * 2));
      } else {
        const spec = window.BastionKeymap.resolveKey(ch, layoutId);
        await typeSingleKey(target, spec, delayMs);
        if (spec.needsDeadKeySpace) {
          await typeSingleKey(target, { key: " ", code: "Space", keyCode: 32 }, delayMs);
        }
        if (delayMs > 0) {
          await sleep(delayMs);
        } else if (i % 15 === 0) {
          await sleep(0);
        }
      }

      if (i % 5 === 0 || i === total - 1) {
        updateProgress(i + 1, total);
      }
    }

    if (!abortFlag && newline === "linux-bracketed" && normalized.includes("\n")) {
      await typeSingleKey(target, { key: "Escape", code: "Escape", keyCode: 27 }, delayMs);
      for (const seqChar of "[201~") {
        await typeSingleKey(target, window.BastionKeymap.resolveKey(seqChar, layoutId), delayMs);
      }
    }

    isTyping = false;
    btnStop.style.display = "none";
    btnType.style.display = "block";
    progressLabel.textContent = abortFlag ? "Stopped" : "Done";
    setTimeout(() => {
      if (!isTyping) progressWrap.style.display = "none";
    }, 1800);
  }

  function showCountdownOverlay(seconds) {
    return new Promise((resolve) => {
      if (!seconds || seconds <= 0) return resolve(true);
      const badge = document.createElement("div");
      Object.assign(badge.style, {
        position: "fixed",
        top: "16px",
        right: "16px",
        zIndex: "2147483647",
        background: "#0f172a",
        color: "#f8fafc",
        padding: "10px 16px",
        borderRadius: "8px",
        fontFamily: "system-ui, -apple-system, sans-serif",
        fontSize: "13px",
        fontWeight: "600",
        boxShadow: "0 10px 25px rgba(0,0,0,0.4)",
        border: "1px solid #38bdf8"
      });
      document.body.appendChild(badge);

      let remaining = seconds;
      badge.textContent = `CopyType Bastion starting in ${remaining}s...`;
      const timer = setInterval(() => {
        remaining -= 1;
        if (remaining <= 0) {
          clearInterval(timer);
          badge.remove();
          resolve(true);
        } else {
          badge.textContent = `CopyType Bastion starting in ${remaining}s...`;
        }
      }, 1000);
    });
  }

  newlineMode.addEventListener("change", () => {
    settings.newlineMode = newlineMode.value;
    safeStorageSet({ newlineMode: newlineMode.value });
  });

  keyboardLayout.addEventListener("change", () => {
    settings.keyboardLayout = keyboardLayout.value;
    safeStorageSet({ keyboardLayout: keyboardLayout.value });
  });

  previewText.addEventListener("input", updateStats);
  btnGrab.addEventListener("click", grabClipboard);

  btnType.addEventListener("click", () => {
    if (previewText.value) {
      startTyping(previewText.value, settings);
    }
  });

  btnStop.addEventListener("click", () => {
    abortFlag = true;
  });

  shadow.getElementById("btnMinimize").addEventListener("click", minimizePanel);
  miniPill.addEventListener("click", () => showPanel(false));
  shadow.getElementById("btnClose").addEventListener("click", hidePanel);
  shadow.getElementById("btnSettings").addEventListener("click", () => {
    safeSendMessage({ action: "OPEN_SETTINGS" });
  });
  shadow.getElementById("btnHelp").addEventListener("click", () => {
    safeSendMessage({ action: "OPEN_HELP" });
  });

  if (isContextValid()) {
    try {
      api.storage.onChanged.addListener((changes) => {
        for (const [key, { newValue }] of Object.entries(changes)) {
          settings[key] = newValue;
        }
        newlineMode.value = settings.newlineMode;
        keyboardLayout.value = settings.keyboardLayout;
        speedBadge.textContent = `Speed: ${settings.typingDelayMs}ms`;
      });

      api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
        if (msg.action === "TOGGLE_PANEL") {
          if (msg.settings) settings = { ...settings, ...msg.settings };
          if (!panelVisible || panelMinimized) {
            showPanel(true);
          } else {
            hidePanel();
          }
          sendResponse({ visible: panelVisible });
          return true;
        }

        if (msg.action === "QUICK_FIRE_TYPE") {
          if (msg.settings) settings = { ...settings, ...msg.settings };
          (async () => {
            try {
              const text = await navigator.clipboard.readText();
              if (!text) return;
              await showCountdownOverlay(settings.quickFireCountdownSec ?? 2);
              startTyping(text, settings);
            } catch {
              // Ignore if clipboard access is blocked
            }
          })();
          sendResponse({ started: true });
          return true;
        }
      });
    } catch {
      // Context invalidated
    }
  }

  (async () => {
    if (!isContextValid()) return;
    try {
      const stored = await api.storage.sync.get(DEFAULT_SETTINGS);
      settings = { ...DEFAULT_SETTINGS, ...stored };

      newlineMode.value = settings.newlineMode;
      keyboardLayout.value = settings.keyboardLayout;
      speedBadge.textContent = `Speed: ${settings.typingDelayMs}ms`;

      if (!settings.quickFire && settings.autoShowPanel && window.location.hostname.includes("bastion.azure.com")) {
        showPanel(true);
      }
    } catch {
      // Context invalidated
    }
  })();
})();