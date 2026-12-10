# CopyType Bastion — Incremental User Stories & Requirements Log (`update_users_stories.md`)

> **Purpose:** Tracks every **new** and **changed** requirement requested from `2026-12-10` onward so that another developer or an LLM can reproduce the exact product behavior, UX details, architectural choices, and security constraints on a similar codebase (or replay these changes cleanly).

---

## 1. Baseline Snapshot (Prior to Incremental Changes — `v0.1.2-beta.4`)

Before applying the user stories logged in **Section 3**, the baseline project has the following architecture and non-negotiable guardrails:

* **Tech Stack & Build:**
  * Strict TypeScript (`src/types.d.ts`, `src/background.ts`, `src/content.ts`, `src/keymap.ts`, `src/options.ts`, `src/theme.ts`) compiled 1-to-1 into readable, comment-preserving root `.js` files via `tsc` (**zero runtime npm dependencies**, no bundlers, no minifiers).
  * Build & packaging commands: `npm run typecheck` and `npm run package` (generates `icons/icon-{16,32,48,128}.png`, `dist/copytype-bastion/`, and deterministic `dist/copytype-bastion-v*.zip`).
* **Cross-Browser Compatibility:**
  * Manifest V3 supporting **Google Chrome**, **Microsoft Edge**, and **Mozilla Firefox 140+** (`background.service_worker` only—never MV2 `background.scripts`; `web_accessible_resources` fallbacks for Firefox).
* **Core Features Already Present in Baseline:**
  * Unidirectional `Local -> VM` keystroke synthesis (`MAX_CHARS = 20000`) on `https://*.bastion.azure.com/*` (`portal.azure.com` and `activeTab` excluded).
  * Editable `#previewText` inside a **closed Shadow DOM** (`mode: "closed"`), shielded at `document_start` from Apache Guacamole / `xterm.js` keyboard & focus hijacking.
  * 4-button action bar: `[ Clear ] [ Grab ] | [ ↵ Enter ] [ Copy-Type ]` (swapping to `■ Stop (Esc)` while active) + Quick-Fire mode + `<16ms` multi-trigger `AbortController` stop.
  * 4 Multi-Line / Shell modes (`windows-crlf` default, `linux-lf`, `linux-bracketed`, `soft-shift-enter`) with `?` popover guide, plus 8 US/EU keyboard layouts with Auto-Detect.
  * Light / Dark / System theme across the floating panel, `options.html`, and `help.html` using CSS `light-dark()`.
  * De-obfuscating, linear-time, fail-closed **Paste Guard** (`rules.json`) + `event.isTrusted` UI guards + anti-framing protection (`window.top !== window.self`) + verified IPC senders (`9.0 / 10` store-signed security posture).

### Invariants & Mandatory Standing Workflow (For Both Developers & LLMs)

Every time you implement a new or changed requirement from this log (or add a new `US-XXX` entry), you **MUST** execute all five rules below without exception:

1. **Zero Egress / Zero Network:** Never add `clipboardWrite`, `tabCapture`, `desktopCapture`, `<all_urls>`, `activeTab`, or external network calls (`connect-src 'self'`).
2. **MV3 & CSP Compliance:** No inline `<script>` tags or `on*=` attributes in HTML; always `async`/`await` (no `.then()` chains); no ephemeral state stored in MV3 service-worker globals.
3. **Closed Shadow DOM & Trusted Gestures:** Keep `mode: "closed"` on `#copytype-bastion-host`, require `event.isTrusted` on sensitive interactive controls, and sanitize all `storage.sync` / IPC inputs.
4. **Mandatory Objective Vulnerability Reassessment (Every Change):**
   * Audit every modified and interacting code path for new vulnerabilities (DOM XSS sinks, Shadow DOM exposure, untrusted synthetic event spoofing, quadratic ReDoS on `20,000`-char inputs, IPC sender spoofing, Clickjacking, permission creep, or residual clipboard data in memory).
   * Plug any vulnerability immediately with inline "why" comments, and **objectively reassess the `1–10` security rating and domain sub-scores** in `SECURITY.md`, `README.md`, and `help.html` (adjusting scores up or down honestly if a security boundary changes).
5. **Official-Stores-Only Assumption & Full Documentation Sync:**
   * **Always assume CopyType Bastion is published, available, and installed *exclusively* via official browser extension stores** (**Chrome Web Store**, **Microsoft Edge Add-ons**, and **Mozilla Firefox Add-ons**—or enterprise MDM policies pinning those official store IDs), with Browser Developer Mode (`Load unpacked`) disabled on end-user machines.
   * **State this Official-Stores-Only assumption explicitly** in `README.md`, `help.html`, `SECURITY.md`, and related docs (label local compilation/packaging strictly for developers and CISO audit verification, never as end-user installation).
   * Synchronously update `update_users_stories.md`, `README.md`, `help.html`, `SECURITY.md`, and `CHROMEWEBSTORE.md`, then run `npm run typecheck && npm run package` so `dist/` and the store `.zip` stay current.

---

## 2. Entry Template (Used for Every New / Changed Requirement)

```markdown
### US-XXX: <Short Imperative Title>
* **Date:** YYYY-MM-DD
* **Type:** `New Requirement` | `Changed Requirement` | `Bug Fix / Refinement` | `Governance / Security`
* **Status:** `Implemented` | `In Progress` | `Proposed`
* **User Story:** As a <role>, I want <capability/change>, so that <benefit/outcome>.
* **Detailed Requirements & Acceptance Criteria:**
  1. ...
* **Technical Implementation Blueprint (For Developer / LLM):**
  * **Files Modified:** `...`
  * **Key Logic / State / CSS Changes:** ...
  * **Edge Cases & Security Considerations:** ...
* **Objective Vulnerability Reassessment (Official-Stores-Only Assumption):**
  * New attack surface introduced / mitigated and impact on the `1–10` security rating.
* **Documentation & Verification:**
  * Updated docs (`README.md`, `help.html`, `SECURITY.md`, `CHROMEWEBSTORE.md`) + test steps.
```

---

## 3. Log of New & Changed User Stories (From `2026-12-10` Onward)

---

### US-001: Auto-Empty Clipboard Preview on Completion (With Settings Option & Keep-on-Stop)
* **Date:** `2026-12-10`
* **Type:** `New Requirement` & `Changed Requirement`
* **Status:** `Implemented`
* **User Story:** As a security-conscious user typing passwords or snippets into Azure Bastion, I want the Clipboard Preview box to automatically empty as soon as typing finishes by default—with a Settings checkbox to keep text if I prefer, and automatic preservation if I stop typing mid-stream—so sensitive text never lingers in browser memory unless I aborted and need to inspect/retry.
* **Detailed Requirements & Acceptance Criteria:**
  1. Add a boolean setting `keepPreviewAfterTyping` (default: **`false`**) in Settings (`options.html` / `storage.sync`):
     * Label: *"Keep text in Clipboard Preview after typing finishes"*
     * Helper description explains that off-by-default empties the preview once typing completes, while stopping mid-stream always keeps the text.
  2. When standard panel `Copy-Type` finishes **without abort (`!signal.aborted`)**:
     * If `keepPreviewAfterTyping === false` (default), clear `previewEl.value = ""`, clear warning banners, and reset character/line counters to `0`.
     * If `keepPreviewAfterTyping === true`, retain `previewEl.value`.
  3. If typing is **aborted/stopped by the user** (`■ Stop (Esc)`, physical `Esc`, minimized pill, or toolbar icon—i.e., `signal.aborted === true`), **always keep** `previewEl.value` regardless of `keepPreviewAfterTyping`.
* **Technical Implementation Blueprint (For Developer / LLM):**
  * **Files Modified:** `src/types.d.ts`, `src/background.ts`, `options.html`, `src/options.ts`, `src/content.ts`.
  * **Key Logic:** Extend `ExtensionSettings` + `DEFAULT_SETTINGS` (`keepPreviewAfterTyping: false`) + `sanitizeSettings()`. In `startTyping()` inside `src/content.ts`, check `if (!signal.aborted)` on completion and call `clearPreviewBuffer()` when `!safeOptions.keepPreviewAfterTyping`. Leave `stopTyping()` non-destructive to `previewEl.value`.
* **Verification:** Run `Copy-Type` to completion with default settings -> preview becomes `""`. Run `Copy-Type` and hit `Stop` mid-run -> preview retains full text. Enable `keepPreviewAfterTyping` in Settings and run `Copy-Type` to completion -> preview retains text.

---

### US-002: Privacy Hide / Show Toggle Shield on Clipboard Preview
* **Date:** `2026-12-10`
* **Type:** `New Requirement`
* **Status:** `Implemented`
* **User Story:** As a user sharing my screen or working in an open office, I want a toggle button in the floating panel to hide or show the Clipboard Preview content on demand, so bystanders cannot shoulder-surf sensitive text while I still retain full `Grab` and `Copy-Type` functionality.
* **Detailed Requirements & Acceptance Criteria:**
  1. Place an accessible pill button (`#btnToggleMask` with `aria-pressed="false" | "true"`) in the `.label-row` header directly above `#previewText` (`🙈 Hide` when visible, `👁 Show` when hidden).
  2. Must work identically across **Chrome, Edge, and Firefox** without relying on WebKit-only `-webkit-text-security` (unsupported on `<textarea>` in Firefox) or reversible CSS `filter: blur()` (vulnerable to screenshot de-blurring).
  3. When masked (`isPreviewMasked === true`):
     * `.preview-wrap.is-masked` hides `<textarea>` glyphs/caret/selection (`color: transparent`, `user-select: none`, `readOnly = true`) and displays an opaque `.preview-mask-shield` overlay inside the preview frame showing character/line counts and *"Ready to Copy-Type · Click 'Show' above to view or edit"*.
     * `Grab`, `Clear`, `↵ Enter`, and `Copy-Type` all continue to work seamlessly while hidden.
* **Technical Implementation Blueprint (For Developer / LLM):**
  * **Files Modified:** `src/content.ts`.
  * **Key Logic / CSS:** Wrap `<textarea id="previewText">` and `<div class="preview-mask-shield" id="previewMaskShield">` inside `<div class="preview-wrap" id="previewWrap">`. Synchronize button labels, `aria-pressed`, `previewEl.readOnly`, and shield text inside `syncMaskUI()`. Guard `#btnToggleMask` with `if (!e.isTrusted) return;`.
* **Verification:** Click `🙈 Hide` -> text disappears behind opaque shield showing char/line count; click `Copy-Type` -> types accurately while staying hidden; click `👁 Show` -> reveals editable text and focuses `#previewText`.

---

### US-003: Pre-Render Password / Secret Key Auto-Hide, User Override & Post-Typing State Restoration
* **Date:** `2026-12-10`
* **Type:** `New Requirement`
* **Status:** `Implemented`
* **User Story:** As a user copying passwords, API tokens, or SSH/PEM private keys, I want CopyType to automatically detect suspected secrets and hide them *before* they become visible in the preview box—allowing me to override (`Show`) if needed, and automatically returning the preview box to my previous Hide/Show setting once typing finishes.
* **Detailed Requirements & Acceptance Criteria:**
  1. **Zero-Flash Pre-Render Detection:** Inspect incoming clipboard text with `looksLikeSecret(text)` **before** assigning `previewEl.value` (and synchronously inside `paste` events on `#previewText`) so suspected secrets never render visibly for even a single frame.
  2. **Secret Detection Coverage (`looksLikeSecret`):** Linear-time `O(n)` heuristics matching:
     * PEM / OpenSSH / PGP / PuTTY private key blocks,
     * JWTs, GitHub/GitLab PATs, AWS `AKIA`/`ASIA` keys, Slack/OpenAI/Anthropic/Google/HuggingFace/npm/PyPI tokens, Azure Storage `AccountKey=` / SAS `sig=` / Entra `~` client secrets, basic-auth URLs (`scheme://user:pass@host`), SQL `IDENTIFIED BY`, and `password=` / `api_key=` / `--password` assignments (ignoring `$VAR` / `null` / `true` placeholders),
     * Single-token passwords, hex/Base64 keys, and multi-word passphrases (`8..256` non-whitespace chars), while excluding normal URLs, Windows/POSIX file paths, emails, semver strings (`v0.1.2-beta.4`), and ordinary code identifiers (`patientCohort2`, `my_table_2026`).
  3. **User Override:** When auto-hidden (`secretSessionActive === true`), the shield displays an amber security notice (`🔑 Auto-hidden: suspected password or key`) and `#btnToggleMask` reads `👁 Show (Override)`. Clicking it reveals the secret for inspection/editing (`🔒 Hide Secret` to re-hide) **without** overwriting the user's prior `baselineMaskMode`.
  4. **Post-Typing Restoration:** Once typing completes (or `Clear` is clicked), reset `secretSessionActive = false` and restore `isPreviewMasked = baselineMaskMode`—meaning:
     * If the user was in **Show** mode before the secret arrived -> returns to **Show** mode.
     * If the user was manually in **Hide** mode before the secret arrived (even if they clicked `Show (Override)` to inspect the secret) -> returns to **Hide** mode.
* **Technical Implementation Blueprint (For Developer / LLM):**
  * **Files Modified:** `src/content.ts`.
  * **Key State Machine:** Maintain three booleans: `baselineMaskMode` (only mutated when toggling while `secretSessionActive === false`), `secretSessionActive`, and `isPreviewMasked`. Route all clipboard population through `applyIncomingPreviewText(raw)` which runs `looksLikeSecret()` -> `syncMaskUI(capped)` -> `previewEl.value = capped`. Call `restorePreSecretMaskState()` upon typing completion and in `clearPreviewBuffer()`.
* **Verification:**
  1. Start in `Show` mode -> grab `P@ssw0rd2026!` -> preview auto-hides before paint -> click `Copy-Type` -> after completion, preview returns to `Show` mode.
  2. Start in `Hide` mode -> grab `ghp_1234567890abcdefghijklmnopqrstuvwx` -> click `Show (Override)` -> click `Copy-Type` -> after completion, preview returns to `Hide` mode.

---

### US-004: Always Empty Internal Captured Buffer After Rapid Typing (Quick-Fire) Completes
* **Date:** `2026-12-10`
* **Type:** `New Requirement`
* **Status:** `Implemented`
* **User Story:** As a Quick-Fire user, I want CopyType's internal captured clipboard buffer/preview emptied automatically as soon as Rapid Typing completes—without touching `clipboardWrite` permissions—so no captured payload remains in extension memory while preserving the `10/10` zero-egress CISO guarantee.
* **Detailed Requirements & Acceptance Criteria:**
  1. Do **not** add `clipboardWrite` to `manifest.json` (preserves strict unidirectional `Local -> VM` security posture in `SECURITY.md`).
  2. Whenever Rapid Typing (`triggerQuickFire` -> `startTyping(..., useQuickHud = true)`) completes (`!signal.aborted`), unconditionally call `clearPreviewBuffer()` (even if `keepPreviewAfterTyping` is `true` in Settings) and drop local string references.
  3. If Quick-Fire is stopped mid-stream by the user (`signal.aborted`), or paused pre-typing due to Paste Guard / `> 20,000` character truncation, keep the preview intact as expected.
* **Technical Implementation Blueprint (For Developer / LLM):**
  * **Files Modified:** `src/content.ts`.
  * **Key Logic:** In `startTyping()`, evaluate `if (useQuickHud || !safeOptions.keepPreviewAfterTyping) { clearPreviewBuffer(); }` inside the `!signal.aborted` completion branch, and clear `text = ""` inside `triggerQuickFire()` once passed to `startTyping`.
* **Verification:** Enable `keepPreviewAfterTyping = true` and `quickFire = true` -> populate preview -> trigger Quick-Fire to completion -> verify `previewEl.value === ""`.

---

### US-005: Double-Click Browser Toolbar Icon to Show / Hide the Floating Panel
* **Date:** `2026-12-10`
* **Type:** `New Requirement`
* **Status:** `Implemented`
* **User Story:** As a user (especially when Quick-Fire Mode is enabled), I want double-clicking the CopyType Bastion browser toolbar icon to toggle showing/hiding the floating preview panel, while a single click in Quick-Fire Mode continues to trigger Rapid Typing (and any click while typing still acts as an instant Stop).
* **Detailed Requirements & Acceptance Criteria:**
  1. **When Busy (`isTyping || isCountingDown`):** First click on the toolbar icon halts typing immediately (`0ms` emergency stop).
  2. **When Idle & Quick-Fire Mode is ON (`quickFire === true`):**
     * **Single click:** Waits `280ms` (`TOOLBAR_DOUBLE_CLICK_MS`); if no second click arrives, starts Quick-Fire (`triggerQuickFire()`).
     * **Double-click (`<= 280ms` between clicks):** Cancels the pending Quick-Fire timer so Quick-Fire does *not* start, and toggles the floating panel (`showPanel(true)` / `hidePanel()`).
  3. **When Idle & Quick-Fire Mode is OFF (`quickFire === false`):**
     * **Single click:** Toggles the floating panel immediately (`0ms`).
     * **Double-click (`<= 320ms`):** Absorbs the second click so double-clicking also cleanly opens/closes the panel once instead of flickering open-then-shut.
  4. Must store zero mutable timer state in the MV3 background service worker (`src/background.ts` stays stateless and forwards `{ action: "TOOLBAR_CLICK", settings }` to `src/content.ts`).
* **Technical Implementation Blueprint (For Developer / LLM):**
  * **Files Modified:** `src/types.d.ts`, `src/background.ts`, `src/content.ts`.
  * **Key Logic:** Add `{ action: "TOOLBAR_CLICK"; settings?: Partial<ExtensionSettings> }` to `ExtensionMessage`. In `src/background.ts` (`api.action.onClicked`), keep the immediate `status.busy -> STOP_TYPING` fast path and otherwise send `TOOLBAR_CLICK`. Implement `handleToolbarClick()` in `src/content.ts` using `pendingQuickFireTimer` (`280ms`) and `lastPanelToggleAt` (`320ms` debounce).
* **Verification:** With `quickFire = true`, single-click toolbar icon -> Quick-Fire starts after `280ms`; double-click toolbar icon within `280ms` -> panel toggles open/closed without starting Quick-Fire. With `quickFire = false`, both single-click and double-click toggle the panel cleanly without flicker.

---

### US-006: Mandatory Vulnerability Reassessment & Explicit Official-Stores-Only Distribution Policy
* **Date:** `2026-12-10`
* **Type:** `Governance / Security`
* **Status:** `Implemented`
* **User Story:** As a product owner and security lead, I want both human developers and LLMs to objectively reassess vulnerabilities and update `README.md`, `help.html`, `SECURITY.md`, and related docs on every requirement change—always assuming and explicitly stating that CopyType Bastion is published and available **exclusively in official browser stores**—so documentation and security ratings never drift or suggest unsafe unpacked end-user installs.
* **Detailed Requirements & Acceptance Criteria:**
  1. Embed standing instructions in `update_users_stories.md` (Section 1 & Section 2 template) requiring every future change to run an objective vulnerability scan/reassessment and update `README.md`, `help.html`, `SECURITY.md`, and `CHROMEWEBSTORE.md`.
  2. Explicitly state across `README.md`, `help.html`, `SECURITY.md`, and `CHROMEWEBSTORE.md` that CopyType Bastion is **published and installed exclusively via official browser extension stores** (**Chrome Web Store**, **Microsoft Edge Add-ons**, and **Mozilla Firefox Add-ons**), keeping Browser Developer Mode disabled for end users.
  3. Frame source-build instructions (`npm ci && npm run package`) strictly for **developers and CISO code-audit verification**, never as end-user installation instructions.
* **Technical Implementation Blueprint (For Developer / LLM):**
  * **Files Modified:** `update_users_stories.md`, `README.md`, `help.html`, `SECURITY.md`, `CHROMEWEBSTORE.md`.
* **Objective Vulnerability Reassessment (Official-Stores-Only Assumption):**
  * Re-audited `US-001`–`US-005`: `looksLikeSecret()` uses bounded single-pass `O(n)` expressions (zero ReDoS backtracking on 20,000-char strings), engages `.is-masked` before `previewEl.value` assignment (zero-frame shoulder-surfing protection), wipes internal buffers on completion (`US-001`, `US-004`), and adds zero manifest permissions (`clipboardWrite` remains absent).
  * Overall objective security score remains **9.0 / 10** under the explicit **Official-Stores-Only** distribution model (`10/10` egress/confidentiality; `-0.7` regex guard vs. intentional insider rewording; `-0.3` local OS clipboard trust).
* **Documentation & Verification:**
  * Verified explicit Official-Stores-Only statements across `README.md`, `help.html`, `SECURITY.md`, and `CHROMEWEBSTORE.md`, and rebuilt `dist/` via `npm run typecheck && npm run package`.

---

### US-007: Objective Security Evaluation & SIA Hardening Documentation for Pre-Render Secret Auto-Hide
* **Date:** `2026-12-10`
* **Type:** `Governance / Security`
* **Status:** `Implemented`
* **User Story:** As a security officer / product owner, I want an objective AppSec evaluation of whether automatic password/key hiding is a true security mitigation, and—because it objectively mitigates visual credential leakage—have it explicitly documented in the Risk Comparison Matrices and Technical Hardening sections of `SECURITY.md`, `README.md`, and `help.html` alongside its honest heuristic boundary.
* **Detailed Requirements & Acceptance Criteria:**
  1. Evaluate pre-render secret auto-hide + post-typing wipe objectively: confirm it mitigates **CWE-200 Visual Credential Exposure** (screen-sharing, meeting recordings, screenshots, shoulder-surfing) and closes a real preview-UI regression where copied passwords would otherwise appear in cleartext next to masked VM `sudo`/`ssh`/logon prompts.
  2. Document why the implementation is technically sound (zero-frame pre-render ordering before `previewEl.value`, opaque shield instead of deconvolution-reversible CSS `blur()` or Firefox-broken `-webkit-text-security`, and default post-typing wipe).
  3. Explicitly state the honest heuristic limitation (single-word low-entropy passwords like `sunshine` may not auto-trigger `looksLikeSecret()`, so manual `🙈 Hide` remains available) without artificially inflating the `9.0 / 10` headline score.
  4. Add a **Password / Screen-Share Exposure** row to the Risk Comparison Matrix and a dedicated hardening item in `SECURITY.md`, `README.md`, and `help.html`.
* **Technical Implementation Blueprint (For Developer / LLM):**
  * **Files Modified:** `SECURITY.md`, `README.md`, `help.html`, `update_users_stories.md`.
* **Objective Vulnerability Reassessment (Official-Stores-Only Assumption):**
  * Mitigates visual/recording credential leakage (`CWE-200`) and lingering post-typing DOM heap exposure without adding permissions. Headline score stays **9.0 / 10** (Official-Stores-Only assumption) because the `-1.0` deduction stems from intentional insider Paste Guard rewording (`-0.7`) and local OS clipboard trust (`-0.3`).
* **Documentation & Verification:**
  * Updated SIA tables and hardening sections in `SECURITY.md`, `README.md`, and `help.html`; rebuilt `dist/` and `.zip` via `npm run typecheck && npm run package`.



