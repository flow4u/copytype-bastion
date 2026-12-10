(() => {
  const api = typeof browser !== "undefined" ? browser : chrome;

  const MAX_CHARS = 20000;
  const SAFETY_RULE_FLAGS = ["", "i", "m", "im"];

  function shouldActivateInThisFrame() {
    const host = window.location.hostname;
    const onBastionHost = host === "bastion.azure.com" || host.endsWith(".bastion.azure.com");
    if (!onBastionHost) return false;
    if (window === window.top) return true;

    try {
      const parentHost = window.parent.location.hostname;
      if (parentHost === "bastion.azure.com" || parentHost.endsWith(".bastion.azure.com")) {
        // Avoid duplicate instances in nested same-origin auth/helper iframes
        return false;
      }
    } catch {
      // Cross-origin parent (e.g., Bastion session iframe embedded in Azure Portal)
      return true;
    }
    return true;
  }

  if (!shouldActivateInThisFrame()) return;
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
  let activeAbortController = null;
  let isTyping = false;
  let isCountingDown = false;
  let panelVisible = false;
  let panelMinimized = false;
  let hudVisible = false;
  let hudDismissTimer = null;
  let lastFocusedTarget = null;
  let safetyRulesPromise = null;

  function isBusy() {
    return isTyping || isCountingDown;
  }

  function isContextValid() {
    try {
      return Boolean(api && api.runtime && api.runtime.id);
    } catch {
      return false;
    }
  }

  async function safeSendMessage(payload) {
    if (!isContextValid()) return;
    try {
      await api.runtime.sendMessage(payload);
    } catch {
      // Context invalidated or background sleeping
    }
  }

  async function safeStorageSet(obj) {
    if (!isContextValid()) return;
    try {
      await api.storage.sync.set(obj);
    } catch {
      // Context invalidated
    }
  }

  function abortableSleep(ms, signal) {
    if (signal?.aborted) return Promise.resolve(false);
    return new Promise((resolve) => {
      const onAbort = () => {
        clearTimeout(timer);
        resolve(false);
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve(true);
      }, ms);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  async function yieldToMainThread(signal) {
    if (signal?.aborted) return;
    if ("scheduler" in window && typeof window.scheduler?.yield === "function") {
      try {
        await window.scheduler.yield();
      } catch {
        // Fallback below
      }
    }
    if (!signal?.aborted) {
      await abortableSleep(0, signal);
    }
  }

  // Track last focused Bastion canvas/input so clicking our Shadow UI doesn't lose VM cursor focus
  document.addEventListener(
    "focusin",
    (e) => {
      if (e.target && e.target.id !== "copytype-bastion-host") {
        lastFocusedTarget = e.target;
      }
    },
    true
  );

  function findSessionInput(doc) {
    return (
      doc.querySelector("textarea[class*='clipboard'], textarea[aria-hidden='true'], textarea.inputarea") ||
      doc.querySelector("canvas")
    );
  }

  function getTargetElement() {
    if (lastFocusedTarget && document.contains(lastFocusedTarget)) {
      if (lastFocusedTarget.tagName === "IFRAME") {
        try {
          const subDoc = lastFocusedTarget.contentDocument;
          if (subDoc) {
            return (
              (subDoc.activeElement && subDoc.activeElement !== subDoc.body ? subDoc.activeElement : null) ||
              findSessionInput(subDoc) ||
              subDoc.body
            );
          }
        } catch {
          // Cross-origin iframe
        }
      }
      return lastFocusedTarget;
    }

    const direct = findSessionInput(document);
    if (direct) return direct;

    for (const frame of document.querySelectorAll("iframe")) {
      try {
        const subDoc = frame.contentDocument;
        if (subDoc) {
          const subTarget = findSessionInput(subDoc);
          if (subTarget) return subTarget;
        }
      } catch {
        // Ignore cross-origin iframes
      }
    }

    return document.body;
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

  async function typeSingleKey(target, keySpec, delayMs, signal) {
    if (signal?.aborted) return;
    let shiftDown = false;
    let altGrDown = false;

    try {
      if (keySpec.shift) {
        dispatchKey(target, "keydown", { key: "Shift", code: "ShiftLeft", keyCode: 16, shift: true });
        shiftDown = true;
      }
      if (keySpec.altGr) {
        dispatchKey(target, "keydown", { key: "AltGraph", code: "AltRight", keyCode: 225, altGr: true });
        altGrDown = true;
      }

      dispatchKey(target, "keydown", keySpec);
      if (keySpec.key.length === 1 || keySpec.key === "Enter" || keySpec.key === "Tab") {
        dispatchKey(target, "keypress", keySpec);
      }

      if ((target.tagName === "TEXTAREA" || target.tagName === "INPUT") && keySpec.key.length === 1) {
        target.value += keySpec.key;
        target.dispatchEvent(new InputEvent("input", { data: keySpec.key, inputType: "insertText", bubbles: true }));
      }

      if (delayMs > 3 && !signal?.aborted) {
        await abortableSleep(Math.floor(delayMs / 3), signal);
      }

      dispatchKey(target, "keyup", keySpec);
    } finally {
      // Guarantee modifiers are never left stuck down if Stop interrupts mid-character
      if (altGrDown) dispatchKey(target, "keyup", { key: "AltGraph", code: "AltRight", keyCode: 225 });
      if (shiftDown) dispatchKey(target, "keyup", { key: "Shift", code: "ShiftLeft", keyCode: 16 });
    }
  }

  async function sendEnter(target, mode, delayMs, signal) {
    if (signal?.aborted) return;
    if (mode === "soft-shift-enter") {
      await typeSingleKey(target, { key: "Enter", code: "Enter", keyCode: 13, shift: true }, delayMs, signal);
    } else {
      await typeSingleKey(target, { key: "Enter", code: "Enter", keyCode: 13 }, delayMs, signal);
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
        width: 368px;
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
        flex-shrink: 0;
      }
      .dot.dot-stop {
        background: #ef4444;
        box-shadow: 0 0 8px #ef4444;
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

      .warn-banner {
        display: none;
        background: rgba(245, 158, 11, 0.14);
        border: 1px solid rgba(245, 158, 11, 0.45);
        color: #fde68a;
        border-radius: 6px;
        padding: 7px 9px;
        font-size: 11px;
        line-height: 1.4;
        margin-bottom: 8px;
      }

      .safety-overlay {
        display: none;
        position: fixed;
        inset: 0;
        z-index: 2147483647;
        align-items: center;
        justify-content: center;
        padding: 16px;
        background: rgba(2, 6, 23, 0.78);
        backdrop-filter: blur(4px);
      }
      .safety-overlay.visible { display: flex; }
      .safety-dialog {
        width: min(460px, 100%);
        max-height: min(80vh, 620px);
        overflow: auto;
        padding: 22px;
        background: #111827;
        border: 1px solid #7f1d1d;
        border-radius: 12px;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.6);
      }
      .safety-title {
        margin-bottom: 8px;
        color: #fecaca;
        font-size: 17px;
        line-height: 1.3;
      }
      .safety-description {
        margin-bottom: 14px;
        color: #cbd5e1;
        font-size: 13px;
        line-height: 1.5;
      }
      .safety-matches {
        display: grid;
        gap: 8px;
        margin: 0 0 18px;
        padding: 0;
        list-style: none;
      }
      .safety-match {
        padding: 10px 12px;
        background: #1e293b;
        border: 1px solid #334155;
        border-radius: 7px;
      }
      .safety-match-title {
        color: #f8fafc;
        font-size: 12px;
        font-weight: 700;
      }
      .safety-match-examples {
        margin-top: 5px;
        color: #cbd5e1;
        font-size: 11px;
        line-height: 1.5;
        overflow-wrap: anywhere;
      }
      .safety-acknowledge {
        width: 100%;
        padding: 9px 12px;
        color: white;
        background: #b91c1c;
        border: 0;
        border-radius: 6px;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
      }
      .safety-acknowledge:hover { background: #991b1b; }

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
        transition: width 0.08s linear;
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
      .meta-limit { color: #fbbf24; font-weight: 600; }

      .actions { display: flex; gap: 8px; }
      button.btn {
        flex: 1;
        padding: 8px 10px;
        border: none;
        border-radius: 6px;
        font-weight: 600;
        font-size: 12px;
        cursor: pointer;
        user-select: none;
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
        user-select: none;
      }
      .pill:hover { background: #1e293b; }
      .pill.pill-busy {
        background: #7f1d1d;
        border-color: #ef4444;
        color: #ffffff;
      }
      .pill.pill-busy:hover { background: #991b1b; }

      .quick-hud {
        display: none;
        position: fixed;
        top: 16px;
        right: 16px;
        z-index: 2147483647;
        align-items: center;
        gap: 10px;
        background: rgba(15, 23, 42, 0.96);
        color: #f8fafc;
        padding: 9px 12px;
        border-radius: 9px;
        font-size: 12px;
        font-weight: 600;
        box-shadow: 0 12px 28px rgba(0, 0, 0, 0.5);
        border: 1px solid #38bdf8;
        user-select: none;
      }
      .hud-stop-btn {
        background: #ef4444;
        color: #ffffff;
        border: none;
        border-radius: 6px;
        padding: 5px 10px;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
      }
      .hud-stop-btn:hover { background: #dc2626; }
    </style>

    <div class="panel" id="panelBox">
      <div class="header" id="dragHandle" title="Drag to move">
        <div class="title-group">
          <span class="dot"></span>
          <span>CopyType Bastion</span>
          <span class="beta">beta.3</span>
        </div>
        <div class="win-controls">
          <button class="win-btn" id="btnHelp" title="Help &amp; Security Assessment">?</button>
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

        <label for="previewText">Clipboard Preview (Editable · Max 20,000 chars)</label>
        <textarea id="previewText" maxlength="20000" placeholder="Click 'Grab Clipboard' or type here..."></textarea>

        <div class="warn-banner" id="warnBanner" role="alert"></div>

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
          <span id="charCount">0 / 20,000 chars · 0 lines</span>
          <span id="speedBadge">Speed: 25ms</span>
        </div>

        <div class="actions">
          <button class="btn btn-grab" id="btnGrab">Grab Clipboard</button>
          <button class="btn btn-type" id="btnType">Copy-Type to VM</button>
          <button class="btn btn-stop" id="btnStop" title="Stop immediately (or press Esc)">Stop (Esc)</button>
        </div>
      </div>
    </div>

    <div class="pill" id="miniPill" title="Restore CopyType Bastion">
      <span class="dot" id="pillDot"></span>
      <span id="pillLabel">CopyType Bastion</span>
    </div>

    <div class="quick-hud" id="quickHud" role="status" aria-live="polite">
      <span id="hudText">CopyType Bastion</span>
      <button class="hud-stop-btn" id="btnHudStop" title="Stop immediately (or press Esc)">Stop (Esc)</button>
    </div>

    <div class="safety-overlay" id="safetyOverlay">
      <section class="safety-dialog" role="alertdialog" aria-modal="true" aria-labelledby="safetyTitle" aria-describedby="safetyDescription" tabindex="-1">
        <h2 class="safety-title" id="safetyTitle">Typing blocked</h2>
        <p class="safety-description" id="safetyDescription"></p>
        <ul class="safety-matches" id="safetyMatches"></ul>
        <button class="safety-acknowledge" id="safetyAcknowledge">Understood</button>
      </section>
    </div>
  `;

  const panelBox = shadow.getElementById("panelBox");
  const miniPill = shadow.getElementById("miniPill");
  const pillDot = shadow.getElementById("pillDot");
  const pillLabel = shadow.getElementById("pillLabel");
  const quickHud = shadow.getElementById("quickHud");
  const hudText = shadow.getElementById("hudText");
  const btnHudStop = shadow.getElementById("btnHudStop");
  const dragHandle = shadow.getElementById("dragHandle");
  const previewText = shadow.getElementById("previewText");
  const warnBanner = shadow.getElementById("warnBanner");
  const safetyOverlay = shadow.getElementById("safetyOverlay");
  const safetyDialog = shadow.querySelector(".safety-dialog");
  const safetyTitle = shadow.getElementById("safetyTitle");
  const safetyDescription = shadow.getElementById("safetyDescription");
  const safetyMatches = shadow.getElementById("safetyMatches");
  const safetyAcknowledge = shadow.getElementById("safetyAcknowledge");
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

  function syncHostVisibility() {
    const anyVisible = panelVisible || hudVisible;
    host.style.display = anyVisible ? "block" : "none";
    if (!panelVisible) {
      panelBox.style.display = "none";
      miniPill.style.display = "none";
    } else if (panelMinimized) {
      panelBox.style.display = "none";
      miniPill.style.display = "flex";
    } else {
      panelBox.style.display = "block";
      miniPill.style.display = "none";
    }
    quickHud.style.display = hudVisible ? "flex" : "none";
  }

  function syncPillState() {
    if (isBusy()) {
      miniPill.classList.add("pill-busy");
      pillDot.classList.add("dot-stop");
      pillLabel.textContent = "Stop Typing (Esc)";
      miniPill.title = "Click to STOP typing immediately";
    } else {
      miniPill.classList.remove("pill-busy");
      pillDot.classList.remove("dot-stop");
      pillLabel.textContent = "CopyType Bastion";
      miniPill.title = "Restore CopyType Bastion";
    }
  }

  function showWarning(msg) {
    if (!msg) {
      warnBanner.style.display = "none";
      warnBanner.textContent = "";
      return;
    }
    warnBanner.textContent = msg;
    warnBanner.style.display = "block";
  }

  function showSafetyWarning(matches) {
    safetyMatches.replaceChildren();

    if (!matches) {
      safetyTitle.textContent = "Typing blocked — safety rules unavailable";
      safetyDescription.textContent =
        "CopyType could not verify this text against its safety rules. Nothing was typed into the VM. Reload the Bastion session and try again.";
    } else {
      safetyTitle.textContent = "Typing blocked — harmful command detected";
      safetyDescription.textContent =
        "The clipboard text matches one or more safeguards for potentially harmful commands. Nothing was typed into the VM.";
      for (const rule of matches) {
        const item = document.createElement("li");
        item.className = "safety-match";

        const target = document.createElement("div");
        target.className = "safety-match-title";
        target.textContent = `${rule.os === "windows" ? "Windows" : "Linux"} · ${rule.target}`;
        item.appendChild(target);

        if (rule.warningExamples.length) {
          const examples = document.createElement("div");
          examples.className = "safety-match-examples";
          examples.textContent = `Examples: ${rule.warningExamples.join("; ")}`;
          item.appendChild(examples);
        }
        safetyMatches.appendChild(item);
      }
    }

    panelVisible = true;
    panelMinimized = false;
    safetyOverlay.classList.add("visible");
    syncHostVisibility();
    safetyAcknowledge.focus();
  }

  function compileSafetyRules(config) {
    if (!config || !Array.isArray(config.rules) || config.rules.length === 0) {
      throw new Error("Clipboard safety rules are missing");
    }

    return config.rules.map((rule) => {
      if (
        !rule ||
        !["linux", "windows"].includes(rule.os) ||
        typeof rule.target !== "string" ||
        !rule.target.trim() ||
        typeof rule.pattern !== "string" ||
        !SAFETY_RULE_FLAGS.includes(rule.flags) ||
        !Array.isArray(rule.catches) ||
        !rule.catches.every((example) => typeof example === "string")
      ) {
        throw new Error("Clipboard safety rule is invalid");
      }
      const regex = new RegExp(rule.pattern, rule.flags);
      if (!rule.catches.every((example) => regex.test(example))) {
        throw new Error("Clipboard safety rule example does not match");
      }
      return { ...rule, regex };
    });
  }

  function getSafetyRules() {
    if (!safetyRulesPromise) {
      safetyRulesPromise = api.runtime
        .sendMessage({ action: "GET_PASTE_RULES" })
        .then((response) => {
          if (!response?.ok) throw new Error("Clipboard safety rules could not be loaded");
          return compileSafetyRules(response);
        });
    }
    return safetyRulesPromise;
  }

  async function blockIfUnsafe(text) {
    let matches;
    try {
      const rules = await getSafetyRules();
      matches = rules
        .filter((rule) => rule.regex.test(text))
        .map((rule) => {
          const warningExamples = rule.catches.filter((example) => text.includes(example));
          return {
            ...rule,
            warningExamples: warningExamples.length ? warningExamples : rule.catches.slice(0, 1)
          };
        });
    } catch {
      showSafetyWarning(null);
      return true;
    }

    if (matches.length) {
      showSafetyWarning(matches);
      return true;
    }
    return false;
  }

  function showHud(message, showStopButton = true, autoHideMs = 0) {
    if (hudDismissTimer) {
      clearTimeout(hudDismissTimer);
      hudDismissTimer = null;
    }
    hudText.textContent = message;
    btnHudStop.style.display = showStopButton ? "inline-block" : "none";
    hudVisible = true;
    syncHostVisibility();

    if (autoHideMs > 0) {
      hudDismissTimer = setTimeout(() => {
        if (!isBusy()) {
          hudVisible = false;
          syncHostVisibility();
        }
      }, autoHideMs);
    }
  }

  function hideHud() {
    if (hudDismissTimer) {
      clearTimeout(hudDismissTimer);
      hudDismissTimer = null;
    }
    hudVisible = false;
    syncHostVisibility();
  }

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
    if (previewText.value.length > MAX_CHARS) {
      const originalLen = previewText.value.length;
      previewText.value = previewText.value.slice(0, MAX_CHARS);
      showWarning(
        `Capped at ${MAX_CHARS.toLocaleString()} chars (input had ${originalLen.toLocaleString()} chars). Check the end of your text before typing, or use Inbox/Airlock for large files.`
      );
    }
    const val = previewText.value;
    const lines = val ? val.split(/\r?\n/).length : 0;
    charCount.textContent = `${val.length.toLocaleString()} / ${MAX_CHARS.toLocaleString()} chars · ${lines} line${lines === 1 ? "" : "s"}`;
    charCount.classList.toggle("meta-limit", val.length >= MAX_CHARS);
  }

  async function grabClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (typeof text !== "string") return;

      if (text.length > MAX_CHARS) {
        previewText.value = text.slice(0, MAX_CHARS);
        showWarning(
          `Clipboard truncated to ${MAX_CHARS.toLocaleString()}-char security cap (copied ${text.length.toLocaleString()} chars). Review the end of your snippet before typing, or use the Airlock/Inbox for larger files.`
        );
      } else {
        previewText.value = text;
        showWarning("");
      }
      updateStats();
      await blockIfUnsafe(text);
    } catch {
      // Clipboard read requires recent user gesture or page focus
    }
  }

  function showPanel(shouldGrab = true) {
    panelVisible = true;
    panelMinimized = false;
    syncPillState();
    syncHostVisibility();
    if (shouldGrab) grabClipboard();
  }

  function hidePanel() {
    panelVisible = false;
    syncHostVisibility();
  }

  function minimizePanel() {
    panelMinimized = true;
    syncPillState();
    syncHostVisibility();
  }

  function updateProgress(current, total) {
    const pct = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;
    progressFill.style.width = `${pct}%`;
    progressLabel.textContent = `Typing ${current.toLocaleString()} / ${total.toLocaleString()} chars`;
    progressPct.textContent = `${pct}%`;

    if (hudVisible && isTyping) {
      hudText.textContent = `Quick-Fire: ${current.toLocaleString()} / ${total.toLocaleString()} (${pct}%)`;
    }
  }

  function stopTyping(reason = "Stopped", broadcast = true) {
    const wasBusy = isBusy();
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    isCountingDown = false;
    isTyping = false;

    btnStop.style.display = "none";
    btnType.style.display = "block";
    syncPillState();

    if (wasBusy) {
      progressLabel.textContent = reason;
      if (hudVisible) {
        showHud(reason, false, 1600);
      }
      setTimeout(() => {
        if (!isBusy()) progressWrap.style.display = "none";
      }, 1800);
      safeSendMessage({ action: "TYPING_STATE_CHANGED", busy: false });
      if (broadcast) {
        safeSendMessage({ action: "BROADCAST_STOP" });
      }
    }
  }

  // Physical Escape key acts as an instant emergency kill switch (ignores synthetic !isTrusted keys)
  window.addEventListener(
    "keydown",
    (e) => {
      if (isBusy() && e.isTrusted && e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        stopTyping("Stopped (Esc)");
      }
    },
    true
  );

  async function runCountdown(seconds, totalChars, signal) {
    const wholeSeconds = Math.max(0, Math.floor(Number(seconds) || 0));
    if (wholeSeconds <= 0) return !signal.aborted;

    for (let remaining = wholeSeconds; remaining > 0; remaining--) {
      if (signal.aborted) return false;
      showHud(`Starting in ${remaining}s (${totalChars.toLocaleString()} chars)...`, true);
      const completed = await abortableSleep(1000, signal);
      if (!completed || signal.aborted) return false;
    }
    return !signal.aborted;
  }

  async function startTyping(rawText, activeOptions, useQuickHud = false) {
    if (isBusy() || !rawText) return;
    if (await blockIfUnsafe(rawText)) return;
    if (isBusy()) return;

    // Enforce hard 20,000-character security ceiling
    const normalized = rawText.slice(0, MAX_CHARS).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const total = normalized.length;
    if (!total) return;

    const controller = new AbortController();
    const { signal } = controller;
    activeAbortController = controller;
    isTyping = true;

    const target = getTargetElement();
    if (target && typeof target.focus === "function") target.focus();

    const delayMs = Math.max(0, Number(activeOptions.typingDelayMs ?? 25));
    const layoutId = activeOptions.keyboardLayout || "us-intl";
    const newline = activeOptions.newlineMode || "linux-lf";

    btnType.style.display = "none";
    btnStop.style.display = "block";
    progressWrap.style.display = "block";
    syncPillState();
    if (useQuickHud || !panelVisible || panelMinimized) {
      showHud(`Typing 0 / ${total.toLocaleString()} (0%)`, true);
    }
    updateProgress(0, total);
    safeSendMessage({ action: "TYPING_STATE_CHANGED", busy: true });

    try {
      if (!signal.aborted && newline === "linux-bracketed" && normalized.includes("\n")) {
        await typeSingleKey(target, { key: "Escape", code: "Escape", keyCode: 27 }, delayMs, signal);
        for (const seqChar of "[200~") {
          if (signal.aborted) break;
          await typeSingleKey(target, window.BastionKeymap.resolveKey(seqChar, layoutId), delayMs, signal);
        }
      }

      let frameDeadline = performance.now() + 16;

      for (let i = 0; i < total; i++) {
        if (signal.aborted) break;

        const ch = normalized[i];
        if (ch === "\n") {
          await sendEnter(target, newline, delayMs, signal);
          if (!signal.aborted) {
            await abortableSleep(Math.max(5, delayMs * 2), signal);
          }
          frameDeadline = performance.now() + 16;
        } else {
          const spec = window.BastionKeymap.resolveKey(ch, layoutId);
          await typeSingleKey(target, spec, delayMs, signal);
          if (!signal.aborted && spec.needsDeadKeySpace) {
            await typeSingleKey(target, { key: " ", code: "Space", keyCode: 32 }, delayMs, signal);
          }

          if (signal.aborted) break;

          if (delayMs > 0) {
            await abortableSleep(delayMs, signal);
            frameDeadline = performance.now() + 16;
          } else if (performance.now() >= frameDeadline || i % 10 === 0) {
            // Yield regularly in 0ms turbo mode so Stop clicks, Esc, and IPC messages execute immediately
            await yieldToMainThread(signal);
            frameDeadline = performance.now() + 16;
          }
        }

        if (!signal.aborted && (i % 5 === 0 || i === total - 1)) {
          updateProgress(i + 1, total);
        }
      }

      if (!signal.aborted && newline === "linux-bracketed" && normalized.includes("\n")) {
        await typeSingleKey(target, { key: "Escape", code: "Escape", keyCode: 27 }, delayMs, signal);
        for (const seqChar of "[201~") {
          if (signal.aborted) break;
          await typeSingleKey(target, window.BastionKeymap.resolveKey(seqChar, layoutId), delayMs, signal);
        }
      }

      if (!signal.aborted) {
        isTyping = false;
        activeAbortController = null;
        btnStop.style.display = "none";
        btnType.style.display = "block";
        syncPillState();
        progressLabel.textContent = "Done";
        if (hudVisible) {
          showHud(`Done (${total.toLocaleString()} chars typed)`, false, 1600);
        }
        setTimeout(() => {
          if (!isBusy()) progressWrap.style.display = "none";
        }, 1800);
        safeSendMessage({ action: "TYPING_STATE_CHANGED", busy: false });
      }
    } catch {
      if (!signal.aborted) {
        stopTyping("Stopped (error)");
      }
    }
  }

  async function triggerQuickFire(incomingSettings) {
    if (isBusy()) {
      stopTyping("Stopped");
      return;
    }
    if (incomingSettings) settings = { ...settings, ...incomingSettings };

    let text = "";
    try {
      text = await navigator.clipboard.readText();
    } catch {
      showHud("Click inside the Bastion tab first so clipboard access is allowed.", false, 3000);
      return;
    }

    if (!text) {
      showHud("Clipboard is empty.", false, 2000);
      return;
    }

    if (await blockIfUnsafe(text)) {
      previewText.value = text.slice(0, MAX_CHARS);
      updateStats();
      return;
    }

    // Never blind-type half of a truncated script in Quick-Fire mode; open preview with clear warning
    if (text.length > MAX_CHARS) {
      previewText.value = text.slice(0, MAX_CHARS);
      showPanel(false);
      showWarning(
        `Quick-Fire paused: Clipboard has ${text.length.toLocaleString()} chars (max ${MAX_CHARS.toLocaleString()}). Review truncated text below before typing, or use the Airlock/Inbox for large files.`
      );
      updateStats();
      return;
    }

    const controller = new AbortController();
    activeAbortController = controller;
    isCountingDown = true;
    syncPillState();
    safeSendMessage({ action: "TYPING_STATE_CHANGED", busy: true });

    const ready = await runCountdown(settings.quickFireCountdownSec ?? 2, text.length, controller.signal);
    isCountingDown = false;

    if (!ready || controller.signal.aborted) {
      activeAbortController = null;
      syncPillState();
      safeSendMessage({ action: "TYPING_STATE_CHANGED", busy: false });
      return;
    }

    activeAbortController = null;
    await startTyping(text, settings, true);
  }

  function bindInstantStop(buttonEl) {
    const handler = (e) => {
      e.preventDefault();
      e.stopPropagation();
      stopTyping("Stopped");
    };
    buttonEl.addEventListener("pointerdown", handler);
    buttonEl.addEventListener("click", handler);
  }

  newlineMode.addEventListener("change", () => {
    settings.newlineMode = newlineMode.value;
    safeStorageSet({ newlineMode: newlineMode.value });
  });

  keyboardLayout.addEventListener("change", () => {
    settings.keyboardLayout = keyboardLayout.value;
    safeStorageSet({ keyboardLayout: keyboardLayout.value });
  });

  previewText.addEventListener("input", () => {
    if (previewText.value.length < MAX_CHARS) {
      showWarning("");
    }
    updateStats();
  });

  btnGrab.addEventListener("click", grabClipboard);
  safetyAcknowledge.addEventListener("click", () => {
    safetyOverlay.classList.remove("visible");
  });
  safetyDialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      safetyOverlay.classList.remove("visible");
    }
  });

  btnType.addEventListener("click", () => {
    if (previewText.value) {
      startTyping(previewText.value, settings, false);
    }
  });

  bindInstantStop(btnStop);
  bindInstantStop(btnHudStop);

  shadow.getElementById("btnMinimize").addEventListener("click", minimizePanel);

  miniPill.addEventListener("pointerdown", (e) => {
    if (isBusy()) {
      e.preventDefault();
      e.stopPropagation();
      stopTyping("Stopped");
    }
  });
  miniPill.addEventListener("click", () => {
    if (isBusy()) {
      stopTyping("Stopped");
      return;
    }
    showPanel(false);
  });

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
        if (!msg || !msg.action) {
          sendResponse({ ok: false });
          return false;
        }

        if (msg.action === "PING_BASTION") {
          sendResponse({ ready: true, busy: isBusy() });
          return false;
        }

        if (msg.action === "STOP_TYPING") {
          stopTyping("Stopped", false);
          sendResponse({ stopped: true });
          return false;
        }

        if (msg.action === "TOGGLE_PANEL") {
          if (isBusy()) {
            stopTyping("Stopped");
            sendResponse({ stopped: true });
            return false;
          }
          if (msg.settings) settings = { ...settings, ...msg.settings };
          if (!panelVisible || panelMinimized) {
            hideHud();
            showPanel(true);
          } else {
            hidePanel();
          }
          sendResponse({ visible: panelVisible });
          return false;
        }

        if (msg.action === "QUICK_FIRE_TYPE") {
          triggerQuickFire(msg.settings);
          sendResponse({ started: true });
          return false;
        }

        return false;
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
      updateStats();

      await safeSendMessage({ action: "BASTION_READY" });

      if (!settings.quickFire && settings.autoShowPanel) {
        showPanel(true);
      }
    } catch {
      // Context invalidated
    }
  })();
})();
