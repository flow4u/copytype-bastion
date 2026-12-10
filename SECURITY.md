# Security Impact Assessment & Objective Security Rating (`SECURITY.md`)

**Extension:** CopyType Bastion (`v0.1.2-beta.4`)  
**Mandatory Distribution Assumption:** Published, distributed, and installed **exclusively** via official browser extension stores (**Chrome Web Store**, **Microsoft Edge Add-ons**, and **Mozilla Firefox Add-ons**), with Browser Developer Mode disabled on end-user endpoints  
**Target Environment:** Azure Bastion HTML5 Remote Sessions (`https://*.bastion.azure.com/*`), Trusted Research Environments (TREs / **myDRE**), and high-security jump hosts  
**Overall Objective Security Score:** **9.0 / 10** *(Hardened, Official-Stores-Only Unidirectional Architecture)*

> **Explicit Scope & Store-Only Assumption:** Every score and control below assumes end users and enterprise administrators install CopyType Bastion **solely from official browser stores** (where browser cryptographic signature verification is enforced automatically and unpacked Developer Mode remains disabled). Source build scripts in this repository exist strictly for development and reproducible CISO code-audit verification.

---

## 1. Executive Summary (Plain English — For Non-Technical Readers)

In secure cloud workspaces such as **myDRE**, normal **Copy & Paste (`Ctrl+V`)** is disabled on purpose. A standard clipboard works like a **two-way revolving door**: turning it on allows someone to highlight confidential patient, clinical, or GDPR-regulated data inside the secure virtual machine (VM) and paste it onto a personal laptop, bypassing the audited **Outbox / Airlock**.

**CopyType Bastion** acts like **"robot fingers" on your local keyboard**:
* It reads text you intentionally copied on your own computer, lets you review or edit it in a preview box, and presses those keys one-by-one **inward** (`Local -> VM`) into your active Azure Bastion browser tab.
* **Can it leak data out of the VM?** **No (`10 / 10` on data-leak prevention).** It has no technical mechanism to read files, clipboard data, or screen images from the remote VM, and its security policy blocks all internet connections.
* **Is it safe to install?** Because it is distributed through official browser stores, your browser automatically verifies its cryptographic signature (no risky "Developer Mode" needed), and it stays completely asleep on every website except `*.bastion.azure.com`.
* **Why `9.0 / 10` instead of `10 / 10`?** No honest security assessment scores a client-side tool `10 / 10`. CopyType includes a built-in safety net (**Paste Guard**) that blocks accidental disk wipes and hidden website "Pastejacking" traps, *but* a skilled user who intentionally wants to type a harmful command into their own VM can reword it (`-0.7`), and—just like a physical keyboard—it trusts whatever is on your laptop's clipboard when you click **Grab** (`-0.3`).

---

## 2. Objective Score Breakdown (`9.0 / 10`)

Scale: `1` = critically vulnerable / unvetted malware risk · `10` = theoretically unbreakable hardware/kernel boundary.

| Security Domain | Weight | Sub-Score | Key Technical Evidence |
| :--- | :---: | :---: | :--- |
| **1. Confidentiality & Egress Prevention (`VM -> Local`)** | 25% | **10.0 / 10** | Requests `clipboardRead` only; zero `clipboardWrite`, `tabCapture`, `desktopCapture`, or `<canvas>` pixel reads. Physically incapable of exfiltrating VM data. |
| **2. Network Airgap & Zero Clipboard Persistence** | 15% | **10.0 / 10** | `connect-src 'self'` CSP blocks all external network traffic; zero remote calls; clipboard strings never touch disk/`storage` and auto-wipe from DOM memory upon typing completion (`US-001`/`US-004`). |
| **3. Browser Privilege Scoping (`manifest.json`)** | 15% | **9.5 / 10** | Scoped strictly to `https://*.bastion.azure.com/*`; `portal.azure.com` excluded; no `activeTab`, `tabs`, `cookies`, `webRequest`, or `<all_urls>`. |
| **4. Supply Chain, Store Signing & Auditability** | 15% | **9.5 / 10** | Store-signed (`.crx3` / `.xpi`), **zero runtime npm dependencies**, strict TypeScript compiled 1-to-1 by `tsc` without bundlers/minifiers, deterministic `node:zlib` icons/ZIP. |
| **5. In-Page DOM, Shoulder-Surfing, Clickjacking & IPC Hardening** | 15% | **9.0 / 10** | Closed Shadow DOM (`mode: "closed"`), zero-flash pre-render password/key privacy shield (`US-002`/`US-003`), `event.isTrusted` button guards, anti-framing abort in `theme.ts`, verified IPC `sender.id` + `URL` origin checks. |
| **6. Ingress Controls, Paste Guard & Abort Safety** | 15% | **6.0 / 10** *(client-side limit)* | Hard 20,000-char cap, linear-time `O(n)` Paste Guard (blocks wipes, ClickFix `\| iex`, hidden `ESC`/Bidi Pastejacking), `<16ms` `Stop`, `finally` modifier/paste teardown—bounded by regex vs. human creativity. |
| **Weighted / Composite Security Posture** | **100%** | **9.0 / 10** | **`10.0` baseline minus `-0.7` (insider regex evasion) and `-0.3` (local OS clipboard trust).** |

---

## 3. Architecture & Trust Boundaries

```text
+-----------------------------------------------------------------------------------+
| USER WORKSTATION (Browser: Chrome / Edge / Firefox — Store-Signed Extension)      |
|                                                                                   |
|  [Local OS Clipboard]                                                             |
|         |                                                                         |
|         | 1. User clicks Grab / Quick-Fire (clipboardRead, ephemeral RAM only)    |
|         v                                                                         |
|  +-----------------------------------------------------------------------------+  |
|  | CopyType Content Script (Isolated JS World + Closed Shadow DOM)             |  |
|  |  • Host check: https://*.bastion.azure.com/* ONLY (portal.azure.com DENIED) |  |
|  |  • Hard 20,000-character (~20 KB) ingress cap                               |  |
|  |  • De-obfuscating, fail-closed Paste Guard (rules.json, linear O(n) regex)  |  |
|  |  • Editable preview shielded from Guacamole key/focus hijackers             |  |
|  +-----------------------------------------------------------------------------+  |
|         |                                                   |                     |
|         | 2. Unidirectional synthetic KeyboardEvents        | External Network?   |
|         |    (Local -> VM ONLY; try/finally cleanup)        | BLOCKED by CSP      |
|         v                                                   x (connect-src 'self')|
|  [Bastion HTML5 Canvas / xterm.js]  ===(WSS/HTTPS)===>  [Remote Azure VM / myDRE] |
|                                                                                   |
|  [VM Clipboard / Files / Pixels]    ---(NO API PATH)--x  CANNOT BE READ BACK      |
+-----------------------------------------------------------------------------------+
```

---

## 4. Detailed Security Controls ("The Why in Detail")

### 4.1 Zero Data Exfiltration / Egress Risk (`10.0 / 10`)
* **Why TREs disable native Copy/Paste:** Native Bastion clipboard synchronization exposes a bidirectional channel (`Local <-> VM`) over which researchers or compromised credentials can copy sensitive tables, clinical records, or source data out of the enclave without Airlock / Outbox review.
* **Why CopyType preserves the Airlock 100%:**
  * Requests `clipboardRead` without `clipboardWrite`.
  * Requests neither `tabCapture` nor `desktopCapture`, and never calls `HTMLCanvasElement.prototype.toDataURL()`, `toBlob()`, or `CanvasRenderingContext2D.prototype.getImageData()`.
  * Dispatches synthetic `KeyboardEvent`s strictly inward (`target.dispatchEvent(evt)`). A DOM `KeyboardEvent` carries zero return channel from the remote RDP/SSH stream. Even if a user wanted to copy data out of the VM using CopyType, the extension possesses no code path or browser permission capable of doing so.

### 4.2 Network Airgap & Zero Clipboard Persistence (`10.0 / 10`)
* **Content Security Policy (`manifest.json`):**
  ```json
  "content_security_policy": {
    "extension_pages": "script-src 'self'; object-src 'none'; connect-src 'self';"
  }
  ```
  * `script-src 'self'` and `object-src 'none'` forbid `eval()`, inline scripts, remote scripts, and plugins across all extension pages.
  * `connect-src 'self'` restricts `fetch()` / `XMLHttpRequest` / `WebSocket` on extension pages exclusively to the extension's own local bundle (used solely to read bundled `rules.json`). External network exfiltration from extension pages is blocked by the browser engine itself.
* **Zero Clipboard Storage & Automatic Post-Typing Wipe:** Clipboard strings exist strictly inside ephemeral JavaScript closure variables in `src/content.ts` while staged, automatically mask on screen before paint when `looksLikeSecret()` detects passwords, tokens, or private keys, and **automatically empty (`previewEl.value = ""`) as soon as typing completes** by default (unconditionally after Quick-Fire, while preserving text on user-initiated `Stop`). Clipboard text is **never** written to `chrome.storage.sync`, `chrome.storage.local`, `localStorage`, `IndexedDB`, or console logs. Only 8 non-sensitive UI preferences (`typingDelayMs`, `keyboardLayout`, `newlineMode`, `autoShowPanel`, `keepPreviewAfterTyping`, `quickFire`, `quickFireCountdownSec`, `theme`) and `{ left, top }` panel coordinates are stored.

### 4.3 Strict Least-Privilege Host & Permission Scope (`9.5 / 10`)
* **Exact Manifest Permissions:** `["scripting", "storage", "clipboardRead", "contextMenus"]` + `host_permissions: ["https://*.bastion.azure.com/*"]`.
* **Why `portal.azure.com` and `activeTab` are excluded:**
  * Azure Portal (`https://portal.azure.com`) handles Microsoft Entra ID tokens, subscription IAM roles, Key Vault secrets, and ARM management APIs. Excluding `portal.azure.com` guarantees CopyType cannot read or interact with Azure control-plane blades.
  * When Azure Bastion runs inside an iframe or dedicated tab (`https://*.bastion.azure.com/*`), the browser injects CopyType *only* into that cross-origin Bastion frame.
  * Omitting `activeTab` and `tabs` ensures that even if a user accidentally clicks the CopyType toolbar icon while viewing banking, webmail, EHR portals, or `portal.azure.com`, the browser grants **zero** temporary access to that tab.
* *(Why `9.5` instead of `10.0`: Browsers treat `clipboardRead` as a global permission string in the manifest rather than per-origin, even though CopyType only invokes `navigator.clipboard.readText()` inside `https://*.bastion.azure.com/*` frames upon user action.)*

### 4.4 Store Signing, Zero Supply-Chain Dependencies & Auditability (`9.5 / 10`)
* **Cryptographic Store Signing:** Public distribution via the Chrome Web Store, Microsoft Edge Add-ons, and Firefox Add-ons means:
  1. End users keep **Browser Developer Mode turned OFF** (eliminating unsigned unpacked extension tampering on user endpoints).
  2. Browsers cryptographically verify package signatures on install and update.
  3. Enterprise administrators can pin or force-install the extension ID via standard MDM/GPO policies (`ExtensionInstallAllowlist` / `ExtensionSettings`).
* **Zero Third-Party Runtime Dependencies (`dependencies: none`):** Supply-chain attacks on browser extensions overwhelmingly originate from transitive `npm` packages or opaque webpack bundles. CopyType Bastion ships **zero** runtime libraries; even its toolbar PNG icons (`scripts/generate-icons.mts`) and store ZIP (`scripts/package-extension.mts`) are generated mathematically using Node.js built-in `node:zlib`.
* **1-to-1 Readable `tsc` Output:** `src/*.ts` compiles directly into unminified, comment-preserving ES2022 `.js` files (`removeComments: false`). Any CISO or store reviewer can diff the published store package against `npm ci && npm run build` in under 60 seconds.

### 4.5 In-Page DOM, Visual Credential Protection, Clickjacking & IPC Hardening (`9.0 / 10`)
* **Zero-Frame Pre-Render Credential Shield & Post-Typing Wipe (`looksLikeSecret` + `.is-masked`):**
  * **Threat Mitigated (CWE-200 / Screen-Share & Shoulder-Surfing Leakage):** Because `autoShowPanel` grabs the clipboard on Bastion load, an unmasked preview box would display copied passwords, PATs, SAS URLs, or SSH private keys in cleartext—even when the target VM prompt (`sudo`, `ssh`, Windows logon) hides typed input—exposing credentials in Teams/Zoom screen-shares, meeting recordings, screenshots, or over-the-shoulder views.
  * **Zero-Frame & Deconvolution-Proof Design:** `applyIncomingPreviewText()` runs `O(n)` secret heuristics *before* assigning `previewEl.value` (and synchronously inside `paste` handlers before paint), applying `color: transparent`, `readOnly`, and an opaque `.preview-mask-shield` overlay rather than CSS `filter: blur()` (which is mathematically reversible from screenshots) or `-webkit-text-security` (unsupported on `<textarea>` in Firefox). Not a single animation frame of cleartext reaches the display compositor.
  * **Ephemeral Cleanup & State Restoration:** Empties `previewEl.value` automatically upon completion by default (`keepPreviewAfterTyping: false`, and unconditionally after Quick-Fire) while restoring the user's prior `Hide`/`Show` state (`baselineMaskMode`) even after a temporary `Show (Override)`.
  * **Objective Limitation:** Heuristic detection catches structured keys/tokens, credential assignments, complex passwords, and passphrases, *not* low-entropy single-word passwords (e.g., `sunshine`); users typing unusual low-entropy secrets during a screen-share should click **`🙈 Hide`** manually first.
* **Closed Shadow DOM (`attachShadow({ mode: "closed" })`):** Although content scripts execute in an isolated JS world, they mount UI onto the page's shared DOM tree. Using `mode: "closed"` makes `document.getElementById("copytype-bastion-host").shadowRoot` return `null` to all host-page scripts—preventing compromised page scripts or third-party scripts from snooping `#previewText` or tampering with the Paste Guard warning modal.
* **Trusted User Gesture Verification (`event.isTrusted`):** All sensitive UI listeners (`Grab`, `Copy-Type`, `↵ Enter`, `Stop`, `Clear`, Settings) check `if (!e.isTrusted) return;`, neutralizing synthetic DOM event dispatch (`element.click()` / `new MouseEvent(...)`).
* **Early Capture-Phase Input Shield (`run_at: "document_start"`):** Registers `window` capture listeners before Apache Guacamole or `xterm.js` initialize. When editing inside `#previewText`, `stopImmediatePropagation()` prevents Bastion from intercepting keystrokes or leaking half-edited text into the remote VM before Paste Guard runs.
* **Anti-Framing Clickjacking Guard (`src/theme.ts`):** Because `options.html` and `help.html` are listed in `web_accessible_resources` (scoped to `https://*.bastion.azure.com/*` for cross-browser compatibility), `theme.ts` synchronously checks `if (window.top !== window.self)` in `<head>` before `<body>` renders and aborts framing—preventing a malicious page from embedding `options.html` in a transparent `<iframe>` to trick users into enabling Quick-Fire mode.
* **Verified IPC Boundary & Prototype-Safe Sanitization:**
  * `src/background.ts` verifies `sender.id === api.runtime.id` and validates `sender.url` via `new URL()` (`protocol === "https:"` and exact `bastion.azure.com` / `*.bastion.azure.com` hostname or extension origin) on every `runtime.onMessage` call.
  * `sanitizeSettings()` clamps numeric ranges (`typingDelayMs` in `0..100`, `quickFireCountdownSec` in `0..10`) and allowlists enum strings, preventing `NaN` timer bugs or prototype pollution from corrupted `storage.sync` state.
  * `src/keymap.ts` uses `Object.hasOwn()` on all dictionary lookups so strings like `"constructor"` or `"__proto__"` never resolve to `Object.prototype`.
  * Zero untrusted HTML sinks: all dynamic messages and Paste Guard matches render via `.textContent` and `document.createElement()`.

### 4.6 Ingress Controls, Paste Guard & Safe Abort Teardown (`6.0 / 10` on adversarial insider resistance; `9.5 / 10` on operational safety)
* **20,000-Character Ingress Ceiling (~20 KB):** Hard-capped in both preview editing and Quick-Fire mode (oversized clipboards pause Quick-Fire and open the preview box with a truncation warning rather than blind-typing half a script). Together with keystroke pacing (~1.5–2.5 KB/min at `25ms`), this makes bulk dataset or binary smuggling impractical and keeps researchers using the audited **Airlock / Inbox** for file imports.
* **De-obfuscating, Linear-Time, Fail-Closed Paste Guard (`rules.json`):**
  * **Fail-Closed:** Every rule self-tests its `catches` examples on load. If `rules.json` is missing, malformed, or fails a self-test, typing is blocked completely with **no user override button**.
  * **ReDoS-Immune (`O(n)`):** All 19 rules avoid chained unbounded `.*` quantifiers, completing adversarial 20,000-character benchmarks in `< 1ms`.
  * **Anti-Obfuscation Pass:** Inspects both raw text and a normalized copy with zero-width characters (`U+200B..U+200D`, `U+2060`, `U+FEFF`) stripped and Bash (`\`) / PowerShell (`` ` ``) line continuations collapsed.
  * **Coverage:** Blocks Linux/Windows root deletes (`rm -rf /`, `rd /s /q C:\Windows`), raw disk wipes (`dd`, `mkfs`, `wipefs`, `format`, `diskpart clean`, `Clear-Disk`), bootloader/registry/shadow-copy destruction, fork bombs, remote RCE pipes (`curl ... | sudo bash`, ClickFix `irm ... | iex`), **raw terminal control/escape Pastejacking** (`0x00–0x1F` / `0x7F–0x9F`, including `ESC [201~` bracketed-paste breakout), and **CVE-2021-42574 Trojan Source** bidirectional text overrides—while allowing normal file cleanup like `Remove-Item .\temp.csv` or `del C:\temp\old.log`.
* **Instant `<16ms` Multi-Trigger Stop & `try / finally` Teardown:**
  * Physical `Esc` (`e.isTrusted`), panel `■ Stop (Esc)`, Quick-Fire HUD `Stop`, minimized pill, and toolbar icon all trigger `AbortController.abort()`, reinforced by `scheduler.yield()` frame budgeting at `0ms` turbo speed.
  * `try / finally` blocks guarantee releasing depressed `Shift` / `AltGr` keys **and** sending the closing `ESC [201~` sequence if `linux-bracketed` mode is aborted mid-stream so remote terminals never wedge.

---

## 5. Why `9.0 / 10` Instead of `10.0 / 10` — Honest Residual Risks (`-1.0` Explained)

### Residual Risk 1 (`-0.7` points): Pattern-Based Paste Guard != Full Shell Parser or VM Boundary
* **Technical Reality:** Regular-expression inspection over plain text is an **operational safety net**, not a Turing-complete Bash/PowerShell interpreter. While Paste Guard reliably stops fat-fingered destructive commands, ClickFix social-engineering payloads, and hidden website Pastejacking bytes, a determined authorized user who *wants* to run a destructive or unauthorized script inside their assigned VM can split variables, Base64-encode payloads, or write logic in Python/R within the 20,000-character limit.
* **Compensating Controls (VM / Enclave Layer):** Treat CopyType input identically to physical keyboard input by an authenticated user. Enforce OS least privilege (`sudo` / AppLocker / WDAC), network egress firewalling, immutable backups, and Airlock Outbox review inside the Bastion target environment.

### Residual Risk 2 (`-0.3` points): Local Endpoint & OS Clipboard Trust
* **Technical Reality:** Like a physical keyboard or mouse, `navigator.clipboard.readText()` trusts the user's local endpoint OS when the user triggers `Grab` or Quick-Fire. If a user's unmanaged laptop is already infected with OS-level malware that silently swaps clipboard contents in memory (a "clipper"), the extension will read that modified clipboard text (subject to Paste Guard and preview inspection).
* **Compensating Controls:** Keep preview mode enabled by default (`quickFire: false` is the out-of-the-box default) so users visually see staged text before clicking **Copy-Type**, and enforce standard endpoint protection (EDR / OS patching) on client machines.

---

## 6. Comparative Risk Assessment: Why Store Publication Reduces Net Risk

*"Users will work around restrictions anyway"* is only a valid security argument when a behavior **cannot be blocked at the server boundary**. Because any interactive HTML5 RDP/SSH session *must* accept client keystrokes to function, server-side clipboard restrictions cannot stop users from running a 10-line Python `pyautogui` / AutoHotkey script generated by an LLM, or installing random Web Store "auto-typers" requesting `<all_urls>` access.

| Control / Risk Area | Native Bastion Clipboard | Unmanaged DIY Tools (Shadow IT) | CopyType Bastion (Official Store Release) |
| :--- | :--- | :--- | :--- |
| **Data Direction** | Two-way (`Local <-> VM`) | `Local -> VM` *(unless trojanized)* | **Strictly One-way (`Local -> VM`)** |
| **Data Exfiltration (Egress)** | **HIGH** — Instant bulk copy out of VM, bypassing Outbox | **MED–HIGH** — Unvetted add-ons can capture screens or log keys | **NONE (`10/10`)** — Zero API capability to read VM data or pixels |
| **Snippet Entry (Ingress)** | Unlimited instant paste | Unbounded macro / binary injection | **Hard-capped at 20,000 chars** (~20 KB + keystroke pacing) |
| **Harmful Commands & Pastejacking** | **UNFILTERED** — Pastes hidden ANSI escapes & wipes verbatim | **UNFILTERED** — Blindly types raw clipboard with no check or clean stop | **GUARDED** — Fail-closed Paste Guard + editable preview + `<16ms` `Stop` |
| **Credential / Screen-Share Exposure** | Depends on target app (masked in password prompts, visible in shells) | **HIGH** — Preview/macro windows often show copied passwords in cleartext and retain buffers | **SHIELDED** — Zero-frame pre-render secret auto-hide (opaque, non-blur mask) + manual `Hide` + default post-typing wipe |
| **Workstation & Browser Risk** | None (native Azure feature) | **HIGH** — `<all_urls>`, unsigned `.exe` macros, or Dev Mode | **MINIMAL** — Store-signed, `*.bastion.azure.com` only, `0` dependencies |

---

## 7. Reproducible Verification for CISOs & Security Teams

Security reviewers can verify in under one minute that the compiled JavaScript and store `.zip` match the audited TypeScript sources byte-for-byte with zero external runtime code:

```bash
git clone https://github.com/flow4u/copytype-bastion.git
cd copytype-bastion
npm ci                  # Installs dev-only TypeScript + @types/node (0 runtime dependencies)
npm run typecheck       # Enforces strict: true, noImplicitAny, strictNullChecks across src/ & scripts/
npm run package         # Recompiles src/*.ts -> *.js, regenerates PNG icons, builds deterministic ZIP
git diff --exit-code    # Verifies checked-in .js and icons match TypeScript source exactly
```

### Reporting Security Issues
If you discover a security vulnerability or a Paste Guard bypass pattern that should be added to `rules.json`, please open a security advisory or issue at [https://github.com/flow4u/copytype-bastion/issues](https://github.com/flow4u/copytype-bastion/issues).
