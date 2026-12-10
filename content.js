/**
 * content.js — In-Page Bastion UI, Paste Guard Validator & Keystroke Synthesis Engine
 *
 * Architecture Overview (for new developers & security auditors):
 *  1. Frame & Host Guard (`shouldActivateInThisFrame`):
 *     Activates strictly on `*.bastion.azure.com` frames and skips nested same-origin helper/auth
 *     iframes so exactly one controller runs per Bastion session.
 *
 *  2. `document_start` Capture Shield:
 *     Injected at `document_start` BEFORE Apache Guacamole / xterm.js scripts attach global keyboard
 *     hijackers. When the user focuses our Shadow DOM `textarea` (`#previewText`), capture-phase
 *     listeners call `stopImmediatePropagation()` so Bastion cannot `preventDefault()` local edits
 *     or leak unfinished typing into the remote VM.
 *
 *  3. Isolated Shadow DOM Floating Panel:
 *     Renders inside an open Shadow Root (`#copytype-bastion-host`) with Light/Dark/System CSS tokens
 *     so Bastion's page styles never bleed into our UI (and overrides Guacamole's inherited
 *     `body { user-select: none }` so the preview `textarea` remains selectable and editable).
 *
 *  4. Fail-Closed Paste Guard + 20,000-Char Ceiling:
 *     Validates text against `rules.json` (via `background.js`, with a direct `runtime.getURL` fetch
 *     fallback for Firefox) before typing a single character. Enforces a hard 20,000-char limit.
 *
 *  5. Abortable Keystroke Loop:
 *     Uses an `AbortController` (`abortableSleep`) + `scheduler.yield()` frame budgeting so `Stop`
 *     (button `pointerdown`, physical `Esc`, minimized pill, or toolbar icon) halts typing in <16ms
 *     even at `0ms` turbo speed, while `try / finally` guarantees `Shift`/`AltGr` are never stuck down.
 */
(() => {
  const api = typeof browser !== "undefined" ? browser : chrome;

  // Hard security ceiling (~20 KB) to support long scripts while preventing bulk file smuggling.
  const MAX_CHARS = 20000;
  const SAFETY_RULE_FLAGS = ["", "i", "m", "im"];

  // Concise per-mode explanations shown in dynamic native `title` tooltips on the mode dropdown.
  const SHELL_MODE_TIPS = {
    "linux-lf":
      "Linux SSH (LF / Enter): Presses Enter after each line. Best for running sequential bash/zsh commands.",
    "linux-bracketed":
      "Linux SSH (Bracketed): Wraps text in ESC [200~...201~ paste markers so vim/nano/bash/zsh paste blocks cleanly without staircase auto-indent or early execution. Terminal only (prints [200~ in GUI apps).",
    "windows-crlf":
      "Windows CMD / PS: Presses Enter (CRLF) with extra RDP console settle pacing so PowerShell, CMD, and Notepad never drop characters after line breaks.",
    "soft-shift-enter":
      "Soft (Shift+Enter): Sends Shift+Enter at line breaks to add newlines WITHOUT submitting early—ideal for PowerShell PSReadLine, Python/R REPLs, RStudio, Jupyter, or chat prompts."
  };

  /**
   * Ensures CopyType initializes once per real Bastion session frame:
   *  - Top-level `*.bastion.azure.com` tabs -> activate.
   *  - Cross-origin Bastion iframe embedded inside Azure Portal -> activate (`window.parent.location` throws).
   *  - Nested same-origin OAuth/telemetry subframes inside Bastion -> skip to avoid duplicate panels.
   */
  function shouldActivateInThisFrame() {
    const hostName = window.location.hostname;
    const onBastionHost = hostName === "bastion.azure.com" || hostName.endsWith(".bastion.azure.com");
    if (!onBastionHost) return false;
    if (window === window.top) return true;

    try {
      const parentHost = window.parent.location.hostname;
      if (parentHost === "bastion.azure.com" || parentHost.endsWith(".bastion.azure.com")) {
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
    newlineMode: "windows-crlf",
    autoShowPanel: true,
    quickFire: false,
    quickFireCountdownSec: 2,
    theme: "system"
  };

  // Runtime state (kept strictly in-memory inside this Bastion frame; clipboard text is never persisted).
  let settings = { ...DEFAULT_SETTINGS };
  let activeAbortController = null;
  let isTyping = false;
  let isCountingDown = false;
  let panelVisible = false;
  let panelMinimized = false;
  let hudVisible = false;
  let hudDismissTimer = null;
  let enterFeedbackTimer = null;
  let lastFocusedTarget = null;
  let wantPreviewFocus = false;
  let safetyRulesPromise = null;

  // Late-bound UI references populated once `document.body` is available (`mountWhenBodyReady`).
  let host = null;
  let previewText = null;
  let safetyOverlay = null;
  let shellHelpPopover = null;
  let syncHostVisibilityFn = null;
  let stopTypingFn = null;
  let startTypingFn = null;

  function isBusy() {
    return isTyping || isCountingDown;
  }

  /**
   * Checks whether the extension runtime context is still alive (becomes false if the user reloads
   * or disables the extension while a Bastion tab remains open).
   */
  function isContextValid() {
    try {
      return Boolean(api && api.runtime && api.runtime.id);
    } catch {
      return false;
    }
  }

  async function safeSendMessage(payload) {
    if (!isContextValid()) return null;
    try {
      return await api.runtime.sendMessage(payload);
    } catch {
      return null;
    }
  }

  /**
   * Opens `options.html` or `help.html` via the background service worker (Chrome/Edge),
   * falling back to `window.open(runtime.getURL(...))` when running without a service worker (Firefox).
   */
  async function openExtensionPage(action, fallbackFile) {
    const res = await safeSendMessage({ action });
    if (res?.ok) return;
    if (!isContextValid()) return;
    try {
      window.open(api.runtime.getURL(fallbackFile), "_blank", "noopener");
    } catch {
      // Ignore if blocked by browser popup policy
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

  async function safeLocalSet(obj) {
    if (!isContextValid() || !api.storage?.local) return;
    try {
      await api.storage.local.set(obj);
    } catch {
      // Ignore local storage errors
    }
  }

  function getSystemScheme() {
    try {
      return window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ? "dark" : "light";
    } catch {
      return "dark";
    }
  }

  function resolveEffectiveTheme(themePref) {
    if (themePref === "light" || themePref === "dark") return themePref;
    return getSystemScheme();
  }

  /**
   * Timer that resolves immediately (`false`) the instant `signal.abort()` fires,
   * allowing `Stop` to interrupt keystroke delays and Quick-Fire countdowns in 0ms.
   */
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

  /**
   * Yields back to the browser main thread during `0ms` turbo typing so pointer clicks,
   * `Escape` key presses, and extension `STOP_TYPING` messages are never starved.
   */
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

  // =========================================================================
  // Early Capture-Phase Event Shield (`run_at: "document_start"`)
  // Must register synchronously BEFORE Bastion/Guacamole scripts load so our
  // `window` capture listeners sit in slot #0 ahead of Guacamole's hijackers.
  // =========================================================================

  function isPreviewTarget(e) {
    if (!previewText) return false;
    const path = typeof e.composedPath === "function" ? e.composedPath() : [];
    return path[0] === previewText;
  }

  function isPanelSelectTarget(e) {
    if (!host) return false;
    const path = typeof e.composedPath === "function" ? e.composedPath() : [];
    return Boolean(path[0] && path[0].tagName === "SELECT" && path.includes(host));
  }

  // Track whether the user intentionally clicked into `#previewText` vs. back onto the VM screen.
  window.addEventListener(
    "pointerdown",
    (e) => {
      if (!host) return;
      const path = typeof e.composedPath === "function" ? e.composedPath() : [];
      if (previewText && path[0] === previewText) {
        wantPreviewFocus = true;
      } else if (!path.includes(host)) {
        wantPreviewFocus = false;
      }
    },
    true
  );

  window.addEventListener(
    "keydown",
    (e) => {
      // 1. Close open shell-mode help popover on physical Escape
      if (e.isTrusted && e.key === "Escape" && shellHelpPopover?.matches?.(":popover-open")) {
        shellHelpPopover.hidePopover?.();
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }

      // 2. Close Paste Guard warning dialog on physical Escape
      if (e.isTrusted && e.key === "Escape" && safetyOverlay?.classList.contains("visible")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        safetyOverlay.classList.remove("visible");
        syncHostVisibilityFn?.();
        return;
      }

      // 3. Emergency Stop on physical Escape (`e.isTrusted` ignores synthetic Escape keys sent in bracketed mode)
      if (isBusy() && e.isTrusted && e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        stopTypingFn?.("Stopped (Esc)");
        return;
      }

      // 4. Protect keyboard navigation inside our panel `<select>` menus from Guacamole
      if (isPanelSelectTarget(e)) {
        e.stopImmediatePropagation();
        return;
      }

      // 5. Protect `#previewText` editing: block Guacamole from calling `preventDefault()` or forwarding
      //    local edits to the remote VM, while leaving native browser `<textarea>` editing intact.
      if (isPreviewTarget(e)) {
        if (e.key === "Escape") {
          wantPreviewFocus = false;
          previewText.blur();
          e.stopImmediatePropagation();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          e.stopImmediatePropagation();
          wantPreviewFocus = false;
          previewText.blur();
          if (previewText.value && !isBusy()) {
            startTypingFn?.(previewText.value, settings, false);
          }
          return;
        }
        e.stopImmediatePropagation();
      }
    },
    true
  );

  // Shield clipboard & input events inside `#previewText` from Bastion listeners.
  for (const evtName of ["keypress", "keyup", "beforeinput", "paste", "copy", "cut", "contextmenu"]) {
    window.addEventListener(
      evtName,
      (e) => {
        if (isPreviewTarget(e)) {
          e.stopImmediatePropagation();
        }
      },
      true
    );
  }

  // Remember the last focused VM input/canvas element, and block Guacamole's `blur` handler from
  // yanking focus out of `#previewText` while the user is actively editing it.
  document.addEventListener(
    "focusin",
    (e) => {
      if (e.target && e.target.id !== "copytype-bastion-host") {
        if (wantPreviewFocus && previewText && !isBusy()) {
          previewText.focus();
          return;
        }
        lastFocusedTarget = e.target;
      }
    },
    true
  );

  // =========================================================================
  // Target Discovery & Synthetic DOM `KeyboardEvent` Dispatch
  // =========================================================================

  /**
   * Locates the active keyboard-receiving element in a Bastion document:
   *  - Linux SSH (`xterm.js`): `textarea.xterm-helper-textarea`
   *  - Windows RDP (`Guacamole.Keyboard`): hidden clipboard/input `textarea` or RDP `<canvas>`
   */
  function findSessionInput(doc) {
    return (
      doc.querySelector(
        "textarea.xterm-helper-textarea, textarea[class*='clipboard'], textarea[aria-hidden='true'], textarea.inputarea"
      ) || doc.querySelector("canvas")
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

  /**
   * Dispatches a single bubbling, composed `KeyboardEvent` (`keydown`, `keypress`, or `keyup`)
   * with both modern (`key`, `code`, `location`) and legacy (`keyCode`, `which`, `charCode`)
   * fields populated so both xterm.js and Apache Guacamole process it accurately.
   */
  function dispatchKey(target, type, keySpec) {
    const keyCode = keySpec.keyCode || (keySpec.key.length === 1 ? keySpec.key.charCodeAt(0) : 0);
    const evt = new KeyboardEvent(type, {
      key: keySpec.key,
      code: keySpec.code || "",
      location: 0,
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

  /**
   * Simulates a complete key press (`Shift`/`AltGr` down -> keydown/keypress -> hold -> keyup -> modifiers up).
   * Uses `try / finally` so if `Stop` aborts mid-character, any depressed `Shift` or `AltGr` modifier
   * is guaranteed to receive a matching `keyup` (preventing "stuck Shift" inside the remote VM).
   */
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
      if (altGrDown) dispatchKey(target, "keyup", { key: "AltGraph", code: "AltRight", keyCode: 225 });
      if (shiftDown) dispatchKey(target, "keyup", { key: "Shift", code: "ShiftLeft", keyCode: 16 });
    }
  }

  /**
   * Resolves `ch` for `layoutId` and automatically appends a flushing `Space` if `ch` is a dead key
   * (such as `'`, `"`, `` ` ``, `~`, or `^` on US International, Dutch, German, French, Spanish, or Nordic).
   */
  async function typeResolvedChar(target, ch, layoutId, delayMs, signal) {
    if (signal?.aborted) return;
    const spec = window.BastionKeymap.resolveKey(ch, layoutId);
    await typeSingleKey(target, spec, delayMs, signal);
    if (!signal?.aborted && spec.needsDeadKeySpace) {
      await typeSingleKey(target, { key: " ", code: "Space", keyCode: 32 }, delayMs, signal);
    }
  }

  /**
   * Transmits a line break according to the selected Multi-line / Shell mode:
   *  - `soft-shift-enter`: `Shift + Enter` (inserts newline without submitting REPL/chat prompts)
   *  - All other modes: Standard `Enter` (`keyCode: 13`, mapped to `LF` in Linux SSH and `VK_RETURN` in RDP)
   */
  async function sendEnter(target, mode, delayMs, signal) {
    if (signal?.aborted) return;
    if (mode === "soft-shift-enter") {
      await typeSingleKey(target, { key: "Enter", code: "Enter", keyCode: 13, shift: true }, delayMs, signal);
    } else {
      await typeSingleKey(target, { key: "Enter", code: "Enter", keyCode: 13 }, delayMs, signal);
    }
  }

  // =========================================================================
  // Shadow DOM UI Initialization (runs as soon as `document.body` exists)
  // =========================================================================

  async function mountWhenBodyReady() {
    if (!document.body) {
      await new Promise((resolve) => {
        window.addEventListener("DOMContentLoaded", resolve, { once: true });
      });
    }

    // Default top-right (`top: 56px; right: 20px`) clears Azure Bastion's top bar AND avoids
    // covering the Windows RDP taskbar / clock in the bottom-right corner.
    host = document.createElement("div");
    host.id = "copytype-bastion-host";
    Object.assign(host.style, {
      position: "fixed",
      top: "56px",
      right: "20px",
      zIndex: "2147483647",
      display: "none"
    });
    document.body.appendChild(host);

    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        :host {
          color-scheme: light dark;
          --bg-panel: rgba(255, 255, 255, 0.97);
          --bg-header: #f1f5f9;
          --bg-control: #ffffff;
          --bg-control-hover: #e2e8f0;
          --border: #cbd5e1;
          --border-strong: #94a3b8;
          --text: #0f172a;
          --text-muted: #475569;
          --brand: #0284c7;
          --brand-hover: #0369a1;
          --brand-text: #0369a1;
          --brand-soft: rgba(2, 132, 199, 0.1);
          --brand-soft-hover: rgba(2, 132, 199, 0.18);
          --brand-border: rgba(2, 132, 199, 0.36);
          --warn-bg: #fffbeb;
          --warn-border: #f59e0b;
          --warn-text: #92400e;
          --dialog-bg: #ffffff;
          --dialog-border: #dc2626;
          --dialog-title: #991b1b;
          --shadow: 0 18px 40px rgba(15, 23, 42, 0.18);
          --scroll-thumb: #94a3b8;
          --scroll-track: #f1f5f9;

          font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          font-size: 13px;
          color: var(--text);
          accent-color: var(--brand);
        }

        @media (prefers-color-scheme: dark) {
          :host(:not([data-theme="light"])) {
            --bg-panel: rgba(15, 23, 42, 0.96);
            --bg-header: #1e293b;
            --bg-control: #1e293b;
            --bg-control-hover: #273549;
            --border: #334155;
            --border-strong: #475569;
            --text: #f8fafc;
            --text-muted: #94a3b8;
            --brand: #0ea5e9;
            --brand-hover: #0284c7;
            --brand-text: #38bdf8;
            --brand-soft: rgba(14, 165, 233, 0.14);
            --brand-soft-hover: rgba(14, 165, 233, 0.24);
            --brand-border: rgba(56, 189, 248, 0.4);
            --warn-bg: rgba(245, 158, 11, 0.14);
            --warn-border: rgba(245, 158, 11, 0.45);
            --warn-text: #fde68a;
            --dialog-bg: #111827;
            --dialog-border: #7f1d1d;
            --dialog-title: #fecaca;
            --shadow: 0 18px 40px rgba(0, 0, 0, 0.55);
            --scroll-thumb: #64748b;
            --scroll-track: #0f172a;
          }
        }

        :host([data-theme="light"]) {
          color-scheme: light;
        }

        :host([data-theme="dark"]) {
          color-scheme: dark;
          --bg-panel: rgba(15, 23, 42, 0.96);
          --bg-header: #1e293b;
          --bg-control: #1e293b;
          --bg-control-hover: #273549;
          --border: #334155;
          --border-strong: #475569;
          --text: #f8fafc;
          --text-muted: #94a3b8;
          --brand: #0ea5e9;
          --brand-hover: #0284c7;
          --brand-text: #38bdf8;
          --brand-soft: rgba(14, 165, 233, 0.14);
          --brand-soft-hover: rgba(14, 165, 233, 0.24);
          --brand-border: rgba(56, 189, 248, 0.4);
          --warn-bg: rgba(245, 158, 11, 0.14);
          --warn-border: rgba(245, 158, 11, 0.45);
          --warn-text: #fde68a;
          --dialog-bg: #111827;
          --dialog-border: #7f1d1d;
          --dialog-title: #fecaca;
          --shadow: 0 18px 40px rgba(0, 0, 0, 0.55);
          --scroll-thumb: #64748b;
          --scroll-track: #0f172a;
        }

        * { box-sizing: border-box; margin: 0; padding: 0; }

        .panel {
          width: 384px;
          background: var(--bg-panel);
          backdrop-filter: blur(10px);
          border: 1px solid var(--border);
          border-radius: 12px;
          box-shadow: var(--shadow);
          overflow: hidden;
        }

        .header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 9px 12px;
          background: var(--bg-header);
          border-bottom: 1px solid var(--border);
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
          color: var(--text);
        }
        .dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #10b981;
          box-shadow: 0 0 8px rgba(16, 185, 129, 0.8);
          flex-shrink: 0;
        }
        .dot.dot-stop {
          background: #ef4444;
          box-shadow: 0 0 8px rgba(239, 68, 68, 0.8);
        }
        .beta {
          font-size: 10px;
          color: var(--brand-text);
          background: var(--brand-soft);
          border: 1px solid var(--brand-border);
          padding: 1px 6px;
          border-radius: 999px;
        }

        .win-controls { display: flex; gap: 3px; }
        .win-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 26px;
          min-height: 26px;
          background: transparent;
          border: 1px solid transparent;
          color: var(--text-muted);
          border-radius: 5px;
          padding: 2px 6px;
          font-size: 12px;
          cursor: pointer;
        }
        .win-btn:hover {
          background: var(--bg-control-hover);
          color: var(--text);
        }
        .win-btn:focus-visible {
          outline: 2px solid var(--brand);
          outline-offset: 1px;
        }

        .body { padding: 12px; }

        .grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
          margin-bottom: 10px;
        }

        .label-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 4px;
          margin-bottom: 4px;
        }
        .label-row label { margin-bottom: 0; }

        label {
          display: block;
          font-size: 11px;
          font-weight: 600;
          color: var(--text-muted);
          margin-bottom: 4px;
        }

        /* Accessible '?' toggletip button next to Multi-line / Shell */
        .tip-btn {
          position: relative;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          border: 1px solid var(--brand-border);
          background: var(--brand-soft);
          color: var(--brand-text);
          font-size: 10px;
          font-weight: 700;
          line-height: 1;
          cursor: pointer;
          flex-shrink: 0;
        }
        /* Expand invisible hit target to >=24px per WCAG 2.5.8 */
        .tip-btn::after {
          content: "";
          position: absolute;
          inset: -5px;
        }
        .tip-btn:hover {
          background: var(--brand-soft-hover);
          border-color: var(--brand);
        }
        .tip-btn:focus-visible {
          outline: 2px solid var(--brand);
          outline-offset: 2px;
        }

        /* Top-layer popover explaining the 4 Multi-line / Shell modes */
        .shell-tip-popover {
          width: min(352px, calc(100vw - 24px));
          background: var(--dialog-bg);
          color: var(--text);
          border: 1px solid var(--brand);
          border-radius: 10px;
          padding: 12px 14px;
          box-shadow: var(--shadow);
          font-size: 11.5px;
          line-height: 1.45;
        }
        @supports (position-area: block-end) {
          .shell-tip-popover {
            inset: auto;
            margin: 6px 0 0;
            position-area: block-end span-inline-end;
            position-try-fallbacks: flip-block, flip-inline;
          }
        }
        .shell-tip-popover h3 {
          font-size: 12px;
          color: var(--brand-text);
          margin-bottom: 6px;
        }
        .shell-tip-popover ul {
          padding-left: 15px;
          display: grid;
          gap: 5px;
        }
        .shell-tip-popover strong { color: var(--text); }

        select, textarea {
          width: 100%;
          background: var(--bg-control);
          color: var(--text);
          border: 1px solid var(--border);
          border-radius: 6px;
          padding: 6px 8px;
          font-size: 12px;
          outline: none;
        }
        select:focus, textarea:focus {
          border-color: var(--brand);
        }

        /* Explicitly override Guacamole's inherited body { user-select: none } */
        textarea {
          height: 112px;
          resize: vertical;
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          line-height: 1.4;
          margin-bottom: 8px;
          scrollbar-color: var(--scroll-thumb) var(--scroll-track);
          -webkit-user-select: text;
          user-select: text;
          cursor: text;
        }

        .warn-banner {
          display: none;
          background: var(--warn-bg);
          border: 1px solid var(--warn-border);
          color: var(--warn-text);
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
          background: rgba(2, 6, 23, 0.72);
          backdrop-filter: blur(4px);
        }
        .safety-overlay.visible { display: flex; }
        .safety-dialog {
          width: min(460px, 100%);
          max-height: min(80vh, 620px);
          overflow: auto;
          padding: 22px;
          background: var(--dialog-bg);
          border: 1px solid var(--dialog-border);
          border-radius: 12px;
          box-shadow: var(--shadow);
        }
        .safety-title {
          margin-bottom: 8px;
          color: var(--dialog-title);
          font-size: 17px;
          line-height: 1.3;
        }
        .safety-description {
          margin-bottom: 14px;
          color: var(--text-muted);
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
          background: var(--bg-header);
          border: 1px solid var(--border);
          border-radius: 7px;
        }
        .safety-match-title {
          color: var(--text);
          font-size: 12px;
          font-weight: 700;
        }
        .safety-match-examples {
          margin-top: 5px;
          color: var(--text-muted);
          font-size: 11px;
          line-height: 1.5;
          overflow-wrap: anywhere;
        }
        .safety-acknowledge {
          width: 100%;
          min-block-size: 34px;
          padding: 9px 12px;
          color: #ffffff;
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
          background: var(--bg-header);
          border-radius: 999px;
          overflow: hidden;
          margin-bottom: 4px;
        }
        .progress-bar-fill {
          height: 100%;
          width: 0%;
          background: linear-gradient(90deg, #0ea5e9, #10b981);
          transition: width 0.08s linear;
        }
        .progress-text {
          display: flex;
          justify-content: space-between;
          font-size: 11px;
          color: var(--brand-text);
        }

        .meta {
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-size: 11px;
          color: var(--text-muted);
          margin-bottom: 10px;
          font-variant-numeric: tabular-nums;
        }
        .meta-limit { color: #d97706; font-weight: 700; }
        .speed-link {
          background: transparent;
          border: none;
          color: var(--text-muted);
          font-size: 11px;
          font-family: inherit;
          cursor: pointer;
          padding: 2px 5px;
          border-radius: 4px;
        }
        .speed-link:hover {
          background: var(--bg-header);
          color: var(--brand-text);
        }
        .speed-link:focus-visible {
          outline: 2px solid var(--brand);
          outline-offset: 1px;
        }

        .actions {
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .action-sep {
          width: 1px;
          height: 22px;
          background: var(--border);
          flex-shrink: 0;
          margin: 0 1px;
        }
        button.btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex: 1;
          min-block-size: 34px;
          padding: 7px 10px;
          border: 1px solid transparent;
          border-radius: 6px;
          font-weight: 600;
          font-size: 12px;
          cursor: pointer;
          user-select: none;
          white-space: nowrap;
          transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease, opacity 0.12s ease, transform 0.06s ease;
        }
        button.btn:focus-visible {
          outline: 2px solid var(--brand);
          outline-offset: 2px;
        }
        button.btn:active:not(:disabled) {
          transform: translateY(1px);
        }
        button.btn:disabled {
          opacity: 0.42;
          cursor: not-allowed;
        }
        .btn-clear {
          flex: 0 0 auto;
          background: transparent;
          color: var(--text-muted);
          border-color: var(--border);
        }
        .btn-clear:hover:not(:disabled) {
          background: var(--bg-header);
          color: var(--text);
          border-color: var(--border-strong);
        }
        .btn-grab {
          flex: 0 0 auto;
          background: var(--bg-header);
          color: var(--text);
          border-color: var(--border);
        }
        .btn-grab:hover:not(:disabled) {
          background: var(--bg-control-hover);
          border-color: var(--border-strong);
        }
        .btn-enter {
          flex: 0 0 auto;
          min-width: 72px;
          background: var(--brand-soft);
          color: var(--brand-text);
          border-color: var(--brand-border);
        }
        .btn-enter:hover:not(:disabled) {
          background: var(--brand-soft-hover);
          border-color: var(--brand);
        }
        .btn-enter.btn-enter-sent {
          background: rgba(16, 185, 129, 0.18);
          color: #10b981;
          border-color: #10b981;
        }
        .btn-type {
          flex: 1;
          background: var(--brand);
          color: #ffffff;
        }
        .btn-type:hover:not(:disabled) { background: var(--brand-hover); }
        .btn-stop {
          flex: 1;
          background: #ef4444;
          color: #ffffff;
          display: none;
        }
        .btn-stop:hover { background: #dc2626; }

        .pill {
          display: none;
          align-items: center;
          gap: 8px;
          background: var(--bg-panel);
          border: 1px solid var(--brand);
          color: var(--text);
          padding: 8px 14px;
          border-radius: 999px;
          font-weight: 600;
          font-size: 12px;
          box-shadow: var(--shadow);
          cursor: pointer;
          user-select: none;
        }
        .pill:hover { background: var(--bg-header); }
        .pill.pill-busy {
          background: #991b1b;
          border-color: #ef4444;
          color: #ffffff;
        }
        .pill.pill-busy:hover { background: #7f1d1d; }

        .quick-hud {
          display: none;
          position: fixed;
          top: 16px;
          right: 16px;
          z-index: 2147483647;
          align-items: center;
          gap: 10px;
          background: var(--bg-panel);
          color: var(--text);
          padding: 9px 12px;
          border-radius: 9px;
          font-size: 12px;
          font-weight: 600;
          box-shadow: var(--shadow);
          border: 1px solid var(--brand);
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
        <div class="header" id="dragHandle" title="Drag to move · Double-click to reset position">
          <div class="title-group">
            <span class="dot"></span>
            <span>CopyType Bastion</span>
            <span class="beta">beta.4</span>
          </div>
          <div class="win-controls">
            <button class="win-btn" id="btnTheme" type="button" title="Toggle light/dark theme" aria-label="Toggle light or dark theme">☀</button>
            <button class="win-btn" id="btnHelp" type="button" title="Help &amp; Security Assessment" aria-label="Open Help and Security Assessment">?</button>
            <button class="win-btn" id="btnSettings" type="button" title="Settings" aria-label="Open Settings">⚙</button>
            <button class="win-btn" id="btnMinimize" type="button" title="Minimize to draggable pill" aria-label="Minimize panel">–</button>
            <button class="win-btn" id="btnClose" type="button" title="Hide (Click toolbar icon to reopen)" aria-label="Hide panel">×</button>
          </div>
        </div>

        <div class="body">
          <div class="grid">
            <div>
              <div class="label-row">
                <label for="newlineMode">Multi-line / Shell</label>
                <button
                  class="tip-btn"
                  id="btnShellTip"
                  type="button"
                  popovertarget="shellHelpPopover"
                  aria-expanded="false"
                  aria-label="Which Multi-line / Shell mode should I choose?"
                  title="Which Multi-line / Shell mode should I choose?"
                >?</button>
              </div>
              <div class="shell-tip-popover" id="shellHelpPopover" popover="auto" role="tooltip">
                <h3>Choosing a Multi-line / Shell Mode</h3>
                <ul>
                  <li><strong>Windows CMD / PS (Default):</strong> Sends Windows <code>Enter</code> (<code>CRLF</code>) with extra console settle pacing for PowerShell, CMD, Notepad, and RStudio.</li>
                  <li><strong>Linux SSH (LF / Enter):</strong> Presses <code>Enter</code> on each line to run commands sequentially in <code>bash</code>/<code>zsh</code>.</li>
                  <li><strong>Linux SSH (Bracketed):</strong> Wraps multi-line blocks in <code>ESC [200~...201~</code> so <code>vim</code>, <code>nano</code>, and modern shells paste cleanly without staircase indenting or early execution <em>(terminal only)</em>.</li>
                  <li><strong>Soft (Shift+Enter):</strong> Adds line breaks <em>without</em> submitting—ideal for PowerShell PSReadLine, RStudio, Jupyter, Python REPLs, or chat boxes.</li>
                </ul>
              </div>
              <select id="newlineMode">
                <option value="windows-crlf">Windows CMD / PS</option>
                <option value="linux-lf">Linux SSH (LF / Enter)</option>
                <option value="linux-bracketed">Linux SSH (Bracketed)</option>
                <option value="soft-shift-enter">Soft (Shift+Enter)</option>
              </select>
            </div>
            <div>
              <label for="keyboardLayout">Keyboard Layout</label>
              <select id="keyboardLayout" title="Match your local OS keyboard so punctuation and dead keys map accurately">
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

          <label for="previewText">Clipboard Preview (Editable · Ctrl+Enter to Type)</label>
          <textarea id="previewText" maxlength="20000" spellcheck="false" autocomplete="off" placeholder="Click here to type, edit, or paste — or click 'Grab'..."></textarea>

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
            <button class="speed-link" id="speedBadge" type="button" title="Adjust typing speed in Settings">Speed: 25ms ⚙</button>
          </div>

          <div class="actions" role="group" aria-label="Clipboard and VM typing actions">
            <button class="btn btn-clear" id="btnClear" type="button" title="Clear preview text">Clear</button>
            <button class="btn btn-grab" id="btnGrab" type="button" title="Grab latest text from local clipboard">Grab</button>
            <span class="action-sep" aria-hidden="true"></span>
            <button class="btn btn-enter" id="btnEnter" type="button" title="Send Enter (CR/LF) to Linux or Windows VM · Shift+Click for Shift+Enter">↵ Enter</button>
            <button class="btn btn-type" id="btnType" type="button" title="Type preview text into active VM window (Ctrl+Enter)">Copy-Type</button>
            <button class="btn btn-stop" id="btnStop" type="button" title="Stop immediately (or press Esc)">■ Stop (Esc)</button>
          </div>
        </div>
      </div>

      <div class="pill" id="miniPill" title="Click to restore · Drag to move">
        <span class="dot" id="pillDot"></span>
        <span id="pillLabel">CopyType Bastion</span>
      </div>

      <div class="quick-hud" id="quickHud" role="status" aria-live="polite">
        <span id="hudText">CopyType Bastion</span>
        <button class="hud-stop-btn" id="btnHudStop" type="button" title="Stop immediately (or press Esc)">Stop (Esc)</button>
      </div>

      <div class="safety-overlay" id="safetyOverlay">
        <section class="safety-dialog" role="alertdialog" aria-modal="true" aria-labelledby="safetyTitle" aria-describedby="safetyDescription" tabindex="-1">
          <h2 class="safety-title" id="safetyTitle">Typing blocked</h2>
          <p class="safety-description" id="safetyDescription"></p>
          <ul class="safety-matches" id="safetyMatches"></ul>
          <button class="safety-acknowledge" id="safetyAcknowledge" type="button">Understood</button>
        </section>
      </div>
    `;

    // Element bindings inside Shadow DOM
    const panelBox = shadow.getElementById("panelBox");
    const miniPill = shadow.getElementById("miniPill");
    const pillDot = shadow.getElementById("pillDot");
    const pillLabel = shadow.getElementById("pillLabel");
    const quickHud = shadow.getElementById("quickHud");
    const hudText = shadow.getElementById("hudText");
    const btnHudStop = shadow.getElementById("btnHudStop");
    const dragHandle = shadow.getElementById("dragHandle");
    const btnTheme = shadow.getElementById("btnTheme");
    const btnShellTip = shadow.getElementById("btnShellTip");
    shellHelpPopover = shadow.getElementById("shellHelpPopover");
    previewText = shadow.getElementById("previewText");
    const warnBanner = shadow.getElementById("warnBanner");
    safetyOverlay = shadow.getElementById("safetyOverlay");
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
    const btnClear = shadow.getElementById("btnClear");
    const btnGrab = shadow.getElementById("btnGrab");
    const btnEnter = shadow.getElementById("btnEnter");
    const btnType = shadow.getElementById("btnType");
    const btnStop = shadow.getElementById("btnStop");

    // Keep `aria-expanded` on the '?' toggletip synchronized with native popover state.
    shellHelpPopover?.addEventListener?.("toggle", (e) => {
      btnShellTip?.setAttribute?.("aria-expanded", e.newState === "open" ? "true" : "false");
    });

    function syncShellModeTooltip() {
      newlineMode.title = SHELL_MODE_TIPS[newlineMode.value] || "";
    }

    /**
     * Applies Light, Dark, or System theme to `:host` and updates the header toggle icon (`☀`/`☾`).
     */
    function applyPanelTheme(themePref) {
      const normalized = themePref === "light" || themePref === "dark" ? themePref : "system";
      if (normalized === "system") {
        host.removeAttribute("data-theme");
      } else {
        host.setAttribute("data-theme", normalized);
      }

      const effective = resolveEffectiveTheme(normalized);
      if (effective === "dark") {
        btnTheme.textContent = "☀";
        btnTheme.title = "Switch to light theme";
        btnTheme.setAttribute("aria-label", "Switch to light theme");
      } else {
        btnTheme.textContent = "☾";
        btnTheme.title = "Switch to dark theme";
        btnTheme.setAttribute("aria-label", "Switch to dark theme");
      }
    }

    try {
      window.matchMedia?.("(prefers-color-scheme: dark)")?.addEventListener?.("change", () => {
        applyPanelTheme(settings.theme);
      });
    } catch {
      // Ignore environments without matchMedia listener
    }

    /**
     * Updates enabled/disabled & visible states across the 4-button action bar so:
     *  - `Clear` and `Copy-Type` dim when the preview is empty.
     *  - `Clear`, `Grab`, and `↵ Enter` lock while actively typing so only `■ Stop (Esc)` is active.
     */
    function syncActionButtons() {
      const busy = isBusy();
      const hasText = previewText.value.length > 0;
      btnClear.disabled = busy || !hasText;
      btnGrab.disabled = busy;
      btnEnter.disabled = busy;
      btnType.disabled = busy || !hasText;
      btnType.style.display = busy ? "none" : "inline-flex";
      btnStop.style.display = busy ? "inline-flex" : "none";
    }

    function syncHostVisibility() {
      const overlayOpen = safetyOverlay.classList.contains("visible");
      const anyVisible = panelVisible || hudVisible || overlayOpen;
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
    syncHostVisibilityFn = syncHostVisibility;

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
        miniPill.title = "Click to restore · Drag to move";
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

    // =======================================================================
    // Paste Guard — Destructive Command Inspection (`rules.json`, Fail-Closed)
    // =======================================================================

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

    /**
     * Validates schema and self-tests every rule in `rules.json` against its own `catches` examples.
     * Throws if any rule is malformed or fails its self-test (causing `blockIfUnsafe` to fail closed).
     */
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

    /**
     * Loads `rules.json` via the background service worker (Chrome/Edge) or falls back to fetching
     * the web-accessible bundle directly (Firefox). Clears cache on error so retries succeed.
     */
    async function getSafetyRules() {
      if (!safetyRulesPromise) {
        safetyRulesPromise = (async () => {
          try {
            let config = null;
            const response = await safeSendMessage({ action: "GET_PASTE_RULES" });
            if (response?.ok) {
              config = response;
            } else {
              const res = await fetch(api.runtime.getURL("rules.json"));
              if (!res.ok) throw new Error("Clipboard safety rules could not be loaded");
              config = await res.json();
            }
            return compileSafetyRules(config);
          } catch (err) {
            safetyRulesPromise = null;
            throw err;
          }
        })();
      }
      return safetyRulesPromise;
    }

    /**
     * Evaluates `text` against all compiled Paste Guard rules.
     * Returns `true` (and displays the blocking modal) if any rule matches OR if rules fail to load.
     */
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

    // =======================================================================
    // Quick-Fire HUD, Dragging & Viewport Clamping
    // =======================================================================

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
    let didMoveDuringDrag = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let dragOffsetX = 0;
    let dragOffsetY = 0;

    function beginDrag(e) {
      if (e.button !== undefined && e.button !== 0) return;
      if (e.target && e.target.tagName === "BUTTON") return;
      isDragging = true;
      didMoveDuringDrag = false;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      const rect = host.getBoundingClientRect();
      dragOffsetX = e.clientX - rect.left;
      dragOffsetY = e.clientY - rect.top;
    }

    dragHandle.addEventListener("mousedown", beginDrag);
    dragHandle.addEventListener("dblclick", (e) => {
      if (e.target && e.target.tagName === "BUTTON") return;
      host.style.left = "auto";
      host.style.bottom = "auto";
      host.style.top = "56px";
      host.style.right = "20px";
      safeLocalSet({ panelPosition: null });
    });

    miniPill.addEventListener("mousedown", (e) => {
      if (isBusy()) return;
      beginDrag(e);
    });

    /**
     * Keeps the floating panel inside the visible browser window when resizing (e.g., snapping windows).
     */
    function clampHostToViewport() {
      if (!host.style.left || host.style.left === "auto") return;
      const width = host.offsetWidth || (panelMinimized ? 160 : 384);
      const height = host.offsetHeight || (panelMinimized ? 40 : 320);
      const currentLeft = parseFloat(host.style.left) || 8;
      const currentTop = parseFloat(host.style.top) || 8;
      const x = Math.max(8, Math.min(window.innerWidth - width - 8, currentLeft));
      const y = Math.max(8, Math.min(window.innerHeight - height - 8, currentTop));
      host.style.left = `${x}px`;
      host.style.top = `${y}px`;
    }

    window.addEventListener(
      "mousemove",
      (e) => {
        if (!isDragging) return;
        if (!didMoveDuringDrag && Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY) < 4) {
          return;
        }
        didMoveDuringDrag = true;
        const width = host.offsetWidth || (panelMinimized ? 160 : 384);
        const height = host.offsetHeight || (panelMinimized ? 40 : 320);
        const x = Math.max(8, Math.min(window.innerWidth - width - 8, e.clientX - dragOffsetX));
        const y = Math.max(8, Math.min(window.innerHeight - height - 8, e.clientY - dragOffsetY));
        host.style.right = "auto";
        host.style.bottom = "auto";
        host.style.left = `${x}px`;
        host.style.top = `${y}px`;
      },
      true
    );

    window.addEventListener(
      "mouseup",
      () => {
        if (isDragging && didMoveDuringDrag && host.style.left && host.style.left !== "auto") {
          safeLocalSet({
            panelPosition: {
              left: parseFloat(host.style.left) || 20,
              top: parseFloat(host.style.top) || 56
            }
          });
        }
        isDragging = false;
      },
      true
    );

    window.addEventListener("resize", clampHostToViewport);

    // Prevent clicks inside our panel from bubbling up to Bastion's global click-to-refocus handler.
    for (const panelEvt of ["mousedown", "mouseup", "click", "dblclick", "pointerdown", "pointerup", "input"]) {
      panelBox.addEventListener(panelEvt, (e) => {
        e.stopPropagation();
      });
    }

    previewText.addEventListener("mousedown", () => {
      wantPreviewFocus = true;
      requestAnimationFrame(() => {
        if (wantPreviewFocus) previewText.focus();
      });
    });

    // =======================================================================
    // Clipboard Grabbing, Keystroke Streaming & Multi-Trigger Emergency Stop
    // =======================================================================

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
      syncActionButtons();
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
        if (previewText.value) {
          await blockIfUnsafe(previewText.value);
        }
      } catch {
        // Browser requires recent user gesture or tab focus to read clipboard
      }
    }

    function showPanel(shouldGrab = true) {
      panelVisible = true;
      panelMinimized = false;
      syncPillState();
      syncHostVisibility();
      clampHostToViewport();
      if (shouldGrab) grabClipboard();
    }

    function hidePanel() {
      wantPreviewFocus = false;
      panelVisible = false;
      safetyOverlay.classList.remove("visible");
      syncHostVisibility();
    }

    function minimizePanel() {
      wantPreviewFocus = false;
      panelMinimized = true;
      syncPillState();
      syncHostVisibility();
      clampHostToViewport();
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

    /**
     * Immediately aborts any in-flight sleep or Quick-Fire countdown via `AbortController`,
     * restores action button states synchronously, and notifies `background.js`.
     */
    function stopTyping(reason = "Stopped", broadcast = true) {
      const wasBusy = isBusy();
      if (activeAbortController) {
        activeAbortController.abort();
        activeAbortController = null;
      }
      isCountingDown = false;
      isTyping = false;

      syncActionButtons();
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
    stopTypingFn = stopTyping;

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

    /**
     * Main keystroke synthesis pipeline:
     *  1. Runs Paste Guard (`blockIfUnsafe`) and enforces the 20,000-char ceiling.
     *  2. Releases preview focus lock and focuses the Bastion session input/canvas.
     *  3. Optionally wraps multi-line text in dead-key-safe xterm bracketed paste sequences.
     *  4. Streams characters with layout/dead-key mapping, mode-tuned Enter pacing, and 16ms frame yields.
     */
    async function startTyping(rawText, activeOptions, useQuickHud = false) {
      if (isBusy() || !rawText) return;
      if (await blockIfUnsafe(rawText)) return;
      if (isBusy()) return;

      const normalized = rawText.slice(0, MAX_CHARS).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
      const total = normalized.length;
      if (!total) return;

      const controller = new AbortController();
      const { signal } = controller;
      activeAbortController = controller;
      isTyping = true;
      wantPreviewFocus = false;
      previewText.blur();

      const target = getTargetElement();
      if (target && typeof target.focus === "function") target.focus();

      const delayMs = Math.max(0, Number(activeOptions.typingDelayMs ?? 25));
      const layoutId = activeOptions.keyboardLayout || "us-intl";
      const newline = activeOptions.newlineMode || "windows-crlf";
      // Windows RDP consoles need slightly longer post-Enter settle time while scrolling prompts.
      const postEnterDelayMs =
        newline === "windows-crlf" ? Math.max(20, Math.round(delayMs * 2.5)) : Math.max(5, delayMs * 2);

      syncActionButtons();
      progressWrap.style.display = "block";
      syncPillState();
      if (useQuickHud || !panelVisible || panelMinimized) {
        showHud(`Typing 0 / ${total.toLocaleString()} (0%)`, true);
      }
      updateProgress(0, total);
      safeSendMessage({ action: "TYPING_STATE_CHANGED", busy: true });

      try {
        // Open xterm bracketed-paste block (`ESC [200~`) using `typeResolvedChar` so dead-key `~` flushes cleanly.
        if (!signal.aborted && newline === "linux-bracketed" && normalized.includes("\n")) {
          await typeSingleKey(target, { key: "Escape", code: "Escape", keyCode: 27 }, delayMs, signal);
          for (const seqChar of "[200~") {
            if (signal.aborted) break;
            await typeResolvedChar(target, seqChar, layoutId, delayMs, signal);
          }
        }

        let frameDeadline = performance.now() + 16;

        for (let i = 0; i < total; i++) {
          if (signal.aborted) break;

          const ch = normalized[i];
          if (ch === "\n") {
            await sendEnter(target, newline, delayMs, signal);
            if (!signal.aborted) {
              await abortableSleep(postEnterDelayMs, signal);
            }
            frameDeadline = performance.now() + 16;
          } else {
            await typeResolvedChar(target, ch, layoutId, delayMs, signal);
            if (signal.aborted) break;

            if (delayMs > 0) {
              await abortableSleep(delayMs, signal);
              frameDeadline = performance.now() + 16;
            } else if (performance.now() >= frameDeadline || i % 10 === 0) {
              await yieldToMainThread(signal);
              frameDeadline = performance.now() + 16;
            }
          }

          if (!signal.aborted && (i % 5 === 0 || i === total - 1)) {
            updateProgress(i + 1, total);
          }
        }

        // Close xterm bracketed-paste block (`ESC [201~`) if not aborted.
        if (!signal.aborted && newline === "linux-bracketed" && normalized.includes("\n")) {
          await typeSingleKey(target, { key: "Escape", code: "Escape", keyCode: 27 }, delayMs, signal);
          for (const seqChar of "[201~") {
            if (signal.aborted) break;
            await typeResolvedChar(target, seqChar, layoutId, delayMs, signal);
          }
        }

        if (!signal.aborted) {
          isTyping = false;
          activeAbortController = null;
          syncActionButtons();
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
    startTypingFn = startTyping;

    async function triggerQuickFire(incomingSettings) {
      if (isBusy()) {
        stopTyping("Stopped");
        return;
      }
      if (incomingSettings) {
        settings = { ...settings, ...incomingSettings };
        applyPanelTheme(settings.theme);
      }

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

      // Pause and open the preview panel instead of blind-typing half of an oversized script.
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
      syncActionButtons();
      syncPillState();
      safeSendMessage({ action: "TYPING_STATE_CHANGED", busy: true });

      const ready = await runCountdown(settings.quickFireCountdownSec ?? 2, text.length, controller.signal);
      isCountingDown = false;

      if (!ready || controller.signal.aborted) {
        activeAbortController = null;
        syncActionButtons();
        syncPillState();
        safeSendMessage({ action: "TYPING_STATE_CHANGED", busy: false });
        return;
      }

      activeAbortController = null;
      await startTyping(text, settings, true);
    }

    /**
     * Binds both `pointerdown` and `click` so Stop triggers on immediate mouse/touch press
     * without waiting for `mouseup`.
     */
    function bindInstantStop(buttonEl) {
      const handler = (e) => {
        e.preventDefault();
        e.stopPropagation();
        stopTyping("Stopped");
      };
      buttonEl.addEventListener("pointerdown", handler);
      buttonEl.addEventListener("click", handler);
    }

    // --- UI Control Listeners ---

    newlineMode.addEventListener("change", () => {
      settings.newlineMode = newlineMode.value;
      syncShellModeTooltip();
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

    btnClear.addEventListener("click", () => {
      previewText.value = "";
      showWarning("");
      safetyOverlay.classList.remove("visible");
      updateStats();
      syncHostVisibility();
      wantPreviewFocus = true;
      previewText.focus();
    });

    /**
     * Sends a standalone `Enter` (`keyCode: 13`, or `Shift+Enter` on `Shift+Click`) directly to the VM
     * so users can execute commands or advance prompts in both Linux SSH and Windows RDP.
     */
    async function sendEnterToVm(shiftKey = false) {
      if (isBusy()) return;
      wantPreviewFocus = false;
      previewText.blur();
      const target = getTargetElement();
      if (target && typeof target.focus === "function") target.focus();

      const holdMs = Math.max(15, Number(settings.typingDelayMs ?? 25));
      await typeSingleKey(
        target,
        { key: "Enter", code: "Enter", keyCode: 13, shift: Boolean(shiftKey) },
        holdMs,
        null
      );

      if (enterFeedbackTimer) clearTimeout(enterFeedbackTimer);
      btnEnter.classList.add("btn-enter-sent");
      btnEnter.textContent = "✓ Enter";
      enterFeedbackTimer = setTimeout(() => {
        btnEnter.classList.remove("btn-enter-sent");
        btnEnter.textContent = "↵ Enter";
        enterFeedbackTimer = null;
      }, 350);
    }

    btnEnter.addEventListener("mousedown", (e) => {
      // Prevent button click from moving browser focus off the remote Bastion session
      e.preventDefault();
    });

    btnEnter.addEventListener("click", (e) => {
      sendEnterToVm(e.shiftKey);
    });

    btnGrab.addEventListener("click", grabClipboard);

    safetyAcknowledge.addEventListener("click", () => {
      safetyOverlay.classList.remove("visible");
      syncHostVisibility();
    });
    safetyDialog.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        safetyOverlay.classList.remove("visible");
        syncHostVisibility();
      }
    });

    btnType.addEventListener("click", () => {
      if (previewText.value) {
        startTyping(previewText.value, settings, false);
      }
    });

    bindInstantStop(btnStop);
    bindInstantStop(btnHudStop);

    btnTheme.addEventListener("click", () => {
      const rendered = resolveEffectiveTheme(settings.theme);
      const target = rendered === "dark" ? "light" : "dark";
      const nextTheme = target === getSystemScheme() ? "system" : target;
      settings.theme = nextTheme;
      applyPanelTheme(nextTheme);
      safeStorageSet({ theme: nextTheme });
    });

    shadow.getElementById("btnMinimize").addEventListener("click", minimizePanel);

    miniPill.addEventListener("pointerdown", (e) => {
      if (isBusy()) {
        e.preventDefault();
        e.stopPropagation();
        stopTyping("Stopped");
      }
    });
    miniPill.addEventListener("click", () => {
      if (didMoveDuringDrag) {
        didMoveDuringDrag = false;
        return;
      }
      if (isBusy()) {
        stopTyping("Stopped");
        return;
      }
      showPanel(false);
    });

    shadow.getElementById("btnClose").addEventListener("click", hidePanel);
    speedBadge.addEventListener("click", () => {
      openExtensionPage("OPEN_SETTINGS", "options.html");
    });
    shadow.getElementById("btnSettings").addEventListener("click", () => {
      openExtensionPage("OPEN_SETTINGS", "options.html");
    });
    shadow.getElementById("btnHelp").addEventListener("click", () => {
      openExtensionPage("OPEN_HELP", "help.html");
    });

    // --- Background IPC & Storage Synchronization ---

    if (isContextValid()) {
      try {
        api.storage.onChanged.addListener((changes, area) => {
          if (area && area !== "sync") return;
          for (const [key, { newValue }] of Object.entries(changes)) {
            settings[key] = newValue;
          }
          newlineMode.value = settings.newlineMode;
          syncShellModeTooltip();
          keyboardLayout.value = settings.keyboardLayout;
          speedBadge.textContent = `Speed: ${settings.typingDelayMs}ms ⚙`;
          applyPanelTheme(settings.theme);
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
            if (msg.settings) {
              settings = { ...settings, ...msg.settings };
              applyPanelTheme(settings.theme);
            }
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

    // Hydrate saved preferences and panel position on initial session mount.
    if (isContextValid()) {
      try {
        const stored = await api.storage.sync.get(DEFAULT_SETTINGS);
        settings = { ...DEFAULT_SETTINGS, ...stored };

        if (api.storage?.local) {
          try {
            const localData = await api.storage.local.get({ panelPosition: null });
            if (
              localData?.panelPosition &&
              typeof localData.panelPosition.left === "number" &&
              typeof localData.panelPosition.top === "number"
            ) {
              host.style.right = "auto";
              host.style.bottom = "auto";
              host.style.left = `${localData.panelPosition.left}px`;
              host.style.top = `${localData.panelPosition.top}px`;
            }
          } catch {
            // Ignore local position restore errors
          }
        }

        newlineMode.value = settings.newlineMode;
        syncShellModeTooltip();
        keyboardLayout.value = settings.keyboardLayout;
        speedBadge.textContent = `Speed: ${settings.typingDelayMs}ms ⚙`;
        applyPanelTheme(settings.theme);
        updateStats();

        await safeSendMessage({ action: "BASTION_READY" });

        if (settings.autoShowPanel) {
          showPanel(true);
        }
      } catch {
        // Context invalidated
      }
    }
  }

  mountWhenBodyReady();
})();
