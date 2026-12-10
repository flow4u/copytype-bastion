# CopyType Bastion `v0.1.2-beta.4`

**Because when Copy-Paste is blocked, you Copy-Type.**

**CopyType Bastion** is a hardened, zero-dependency browser extension for **Google Chrome, Microsoft Edge, and Mozilla Firefox** that types text from your local clipboard into **Azure Bastion** HTML5 remote sessions (Windows RDP & Linux SSH) one keystroke at a time.

> **Zero Access Outside Bastion & Official-Stores-Only Distribution:** CopyType Bastion is distributed **exclusively through official browser extension stores** (**Chrome Web Store**, **Microsoft Edge Add-ons**, and **Mozilla Firefox Add-ons**) so browsers cryptographically verify every release and end users keep Browser Developer Mode **OFF**. It **only wakes up inside active Azure Bastion sessions** (`https://*.bastion.azure.com/*`), has zero permissions on `portal.azure.com` or any other website, makes zero internet connections, and never saves your clipboard text.

---

## 1. What Does This Do? (Plain-English Guide for Everyday Users)

When you work inside a secure cloud workspace (such as **myDRE** via Azure Bastion), normal **Copy & Paste (`Ctrl+V`)** is turned off on purpose. That's because a normal clipboard is a **two-way street**: if it were turned on, someone could copy confidential patient or research data *out* of the secure computer onto their own laptop.

The catch? Typing a 50-line R script, SQL query, PowerShell command, or complex password by hand is slow and full of typos.

**CopyType Bastion acts like "robot fingers" on your keyboard:**
1. You copy text on your own laptop (`Ctrl+C` / `Cmd+C`).
2. You check (or edit) it inside CopyType's small floating preview box.
3. CopyType presses those keys one-by-one **into** your remote session (`Local -> VM`).
4. Because it only presses keys inward, **it is physically impossible for it to copy data, files, or screen contents out of the secure VM.**

---

## 2. Installation (Official Browser Stores Only)

### For Everyday Users & Enterprise Rollouts
CopyType Bastion is intended to be installed **only from official, cryptographically signed browser extension stores** (keeping Browser Developer Mode turned **OFF** on user workstations):
1. Install **CopyType Bastion** from your browser's official store:
   * **Google Chrome:** Install from the **Chrome Web Store**
   * **Microsoft Edge:** Install from **Microsoft Edge Add-ons**
   * **Mozilla Firefox (140+):** Install from **Mozilla Firefox Add-ons (AMO)**
   * *(Enterprise IT / MDM administrators can pin or force-install the official store extension ID via standard browser `ExtensionSettings` / `ExtensionInstallAllowlist` policies.)*
2. Click the puzzle-piece icon in your browser toolbar and **pin CopyType Bastion**.

### Reproducible Source Build (For Developers & CISO Code Audits Only)
> *Note: Local compilation is provided strictly for extension development and independent CISO / security-officer verification that the official store package matches this repository byte-for-byte—end users should always install from the official stores above.*

Written in **strict TypeScript (`src/*.ts`)** with **zero runtime npm dependencies**, no bundlers, and no minifiers (`tsc` emits 1-to-1 readable, commented ES2022 JavaScript):

```bash
npm ci                 # Installs dev-only TypeScript + @types/node (0 runtime packages)
npm run typecheck      # Runs strict tsc checks across src/ and scripts/
npm run build          # Compiles src/*.ts -> root *.js and regenerates PNG icons via node:zlib
npm run package        # Outputs clean dist/copytype-bastion/ folder + store-ready .zip
git diff --exit-code   # Confirms committed .js and icons match TypeScript source byte-for-byte
```

---

## 3. Step-by-Step: How to Use It

1. **Connect to Your Bastion VM:** Open your Windows RDP or Linux SSH session (`*.bastion.azure.com`). The toolbar icon shows green **`ON`** (or blue **`⚡`** in Quick-Fire mode), and the floating panel appears at the top-right (leaving the Windows Start bar and clock clear).
2. **Prepare Your Text (Up to 20,000 Characters):**
   * Copy text locally (`Ctrl+C` / `Cmd+C`) and click **Grab**, or click directly inside the **Clipboard Preview** box to type, edit, or paste.
   * **Privacy Hide/Show & Automatic Password Shield:** Click **`🙈 Hide` / `👁 Show`** above the preview anytime to mask sensitive text on screen. If your clipboard smells like a password, API token, or SSH/PEM key, CopyType **automatically hides it before it renders** (click **`👁 Show (Override)`** if you want to check it; once typed, the preview returns to your previous Hide/Show mode).
   * **Auto-Emptied After Typing:** By default, the preview automatically empties once typing completes (and always empties after Quick-Fire), while **stopping mid-stream keeps your text**. You can enable *"Keep text in Clipboard Preview after typing finishes"* in Settings if you repeat the same snippet often.
   * *(For large files over 20,000 characters, use your workspace's official **Inbox / Airlock** upload.)*
3. **Click Inside the VM & Type:**
   * Click inside the remote app (PowerShell, Notepad, RStudio, VS Code, or Linux SSH terminal) where you want text typed.
   * Click **Copy-Type** (or press `Ctrl+Enter` / `Cmd+Enter` inside the preview box).
   * Click **`↵ Enter`** anytime to send a Return key (`CR/LF`) straight to the VM without losing VM focus (`Shift+Click` sends `Shift+Enter`).
4. **Stop Instantly If Needed:** Halt typing in `<16ms` using **any** of four triggers:
   * Press your physical **`Esc`** key,
   * Click the red **`■ Stop (Esc)`** button in the panel or Quick-Fire bar,
   * Click the red **`Stop Typing (Esc)`** minimized pill, or
   * Click the **CopyType Bastion** browser toolbar icon.
5. **Customize & Quick-Fire:** Click **`☀` / `☾`** for Light or Dark mode, drag the header to move the panel (double-click header to reset), or click **`⚙`** to adjust typing speed (`0ms–100ms`), keyboard layout (**Auto-Detect** supported for US International, US QWERTY, Dutch, UK, German QWERTZ, French AZERTY, Spanish, and Nordic), or **Quick-Fire Mode** (single-click toolbar icon = Quick-Fire; **double-click toolbar icon** = show/hide preview panel).

---

## 4. Which "Multi-line / Shell" Mode Should I Pick?

Pressing a plain `Enter` key at the end of every line behaves differently depending on what app is focused inside your VM. Click the **`?`** button next to **Multi-line / Shell** in the panel anytime, or use this guide:

| Mode | Best Used For | What It Does | Watch Out For |
| :--- | :--- | :--- | :--- |
| **Windows CMD / PS (Default)** | **Everyday Windows RDP:** PowerShell, CMD, Notepad, RStudio scripts, VS Code | Presses Windows `Enter` (`CRLF`) + a brief console settle pause so Windows doesn't drop characters while scrolling | Best default for Windows sessions |
| **Linux SSH (LF / Enter)** | Running sequential commands in Linux SSH (`bash` / `zsh`) | Presses standard `Enter` after each line | Can cause cascading "staircase" auto-indent inside `vim` |
| **Linux SSH (Bracketed)** | Pasting multi-line scripts into **Linux terminal apps** (`vim`, `neovim`, `nano`, `ipython`, `bash`/`zsh`) | Wraps text in `ESC [200~` … `ESC [201~` paste markers so blocks land cleanly without staircase indenting or early execution | **Terminal only:** GUI apps like Notepad don't understand terminal codes and will literally type `[200~` |
| **Soft (Shift+Enter)** | **Interactive prompts & chat boxes** where `Enter` submits too early: PowerShell PSReadLine, Python/R REPLs, Jupyter, SQL | Holds `Shift + Enter` at line breaks so lines stay in one block *(click **`↵ Enter`** once at the end to execute)* | Plain text editors treat `Shift+Enter` like a normal newline |

---

## 5. Security Impact Assessment (SIA) & Objective Security Rating

> **Full CISO & Stakeholder Report:** See **[SECURITY.md](SECURITY.md)** for the complete domain-by-domain scoring rubric, trust-boundary diagram, Pastejacking/IPC hardening breakdown, and reproducible audit steps.

### Objective Security Score: **9.0 / 10** *(Assumes Official-Stores-Only Installation)*

* **Explicit Distribution Assumption:** This security assessment and its **9.0 / 10** rating explicitly assume CopyType Bastion is published and installed **exclusively from official browser stores** (**Chrome Web Store**, **Microsoft Edge Add-ons**, and **Mozilla Firefox Add-ons**), ensuring cryptographic signature enforcement and keeping Browser Developer Mode disabled on user endpoints.
* **For Non-Technical Readers:** On preventing data leaks out of your secure VM, CopyType is **10/10**—it physically has no way to read files, clipboard data, or screen images from the remote computer, cannot connect to the internet, automatically hides suspected passwords/keys on screen before they render, and empties the preview box as soon as typing completes. Why **9.0/10** overall instead of 10/10? Because no honest security tool claims perfection: its built-in dangerous-command blocker catches common accidents and website traps, but a skilled user who *wants* to type a harmful command into their own VM can reword it (`-0.7`), and like your physical keyboard, it trusts your local laptop's clipboard when you click Grab (`-0.3`).

### Risk Comparison Matrix

| Control / Risk Area | Native Bastion Clipboard | Unmanaged DIY Tools (Shadow IT) | CopyType Bastion (Audited / Hardened) |
| :--- | :--- | :--- | :--- |
| **Data Direction** | Bidirectional (`Local <-> VM`) | `Local -> VM` *(unless malicious)* | **Strictly Unidirectional (`Local -> VM`)** |
| **Data Leak Out (Egress)** | **HIGH** — Instant bulk copy out of VM, bypassing Outbox | **MED–HIGH** — Unvetted add-ons/macros can scrape screens or log keys | **NONE** — Cannot read VM clipboard, files, or `<canvas>` pixels |
| **Code / Snippet In (Ingress)** | Unlimited instant paste | Unbounded script/macro injection | **Hard-capped at 20,000 chars** (~20 KB ceiling + keystroke pacing) |
| **Harmful Commands & Pastejacking** | **UNFILTERED** — Pastes hidden ANSI escapes & destructive commands verbatim | **UNFILTERED** — Blindly types raw clipboard with no check, preview, or clean stop | **GUARDED** — Fail-closed Paste Guard (blocks wipes, ClickFix `\| iex`, hidden `ESC`/Bidi Pastejacking) + editable preview & `Stop (Esc)` |
| **Password / Screen-Share Exposure** | Masked only if target prompt masks input | **HIGH** — Often displays copied secrets in cleartext UI and leaves them in memory | **SHIELDED** — Zero-frame pre-render auto-hide for suspected passwords/keys + manual `Hide` toggle + default post-typing buffer wipe |
| **Browser Attack Surface** | None (native Azure feature) | **HIGH** — `<all_urls>`, `activeTab`, unsigned `.exe` tools, or Dev Mode | **MINIMAL** — `https://*.bastion.azure.com/*` only; no `activeTab`; `connect-src 'self'`; `0` deps |

### Technical Architecture & Hardening Controls (For CISOs, DPOs & Penetration Testers)

1. **Strict Least-Privilege Manifest (Zero Non-Bastion Access):**
   * Requests only `["scripting", "storage", "clipboardRead", "contextMenus"]` and `host_permissions: ["https://*.bastion.azure.com/*"]`.
   * Explicitly omits `clipboardWrite`, `tabs`, `activeTab`, `tabCapture`, `desktopCapture`, and `<all_urls>`. Even `https://portal.azure.com/*` is outside scope so the extension cannot inspect Azure IAM blades or management tokens.
2. **Network Airgap, Pre-Render Secret Shield & Post-Typing Wipe:**
   * Enforces `content_security_policy.extension_pages: "script-src 'self'; object-src 'none'; connect-src 'self';"` with zero external network requests.
   * **Visual Credential Protection (Screen-Share & Shoulder-Surfing Defense):** `looksLikeSecret()` evaluates clipboard text *before* populating `#previewText` (and synchronously on `paste`), activating an opaque privacy shield (not reversible CSS `blur()` or WebKit-only `-webkit-text-security`) so copied passwords, PATs, SAS tokens, and SSH/PEM keys never flash in cleartext for even one frame.
   * **Ephemeral Buffer Hygiene:** Automatically wipes `#previewText` upon typing completion by default (and unconditionally after Quick-Fire, while preserving text on user `Stop`), restores prior `Hide`/`Show` state, and never writes clipboard data to `storage.sync`, `storage.local`, or `localStorage`. *(Heuristic limitation: low-entropy single-word passwords without symbols/digits/assignment context may not auto-trigger; use manual **`🙈 Hide`** during screen-shares if needed.)*
3. **Closed Shadow DOM, `isTrusted` Gestures & Anti-Framing Defense:**
   * **Closed Shadow Root (`mode: "closed"`):** `host.shadowRoot` evaluates to `null` in the host page's Main World, preventing compromised page scripts or third-party scripts from reading `#previewText` or manipulating the Paste Guard modal.
   * **Trusted User Activation (`event.isTrusted`):** Sensitive UI buttons (`Grab`, `Copy-Type`, `Enter`, `Stop`, Settings) ignore synthetic untrusted DOM events.
   * **Clickjacking Protection:** `theme.ts` aborts rendering synchronously if `window.top !== window.self`, preventing cross-origin framing of `options.html` or `help.html`.
   * **IPC Sender & Storage Hardening:** `background.ts` verifies `sender.id === runtime.id` and `new URL()` HTTPS `*.bastion.azure.com` origins on every message, clamps/allowlists all `storage.sync` settings, and uses `Object.hasOwn()` on all keymap dictionaries.
4. **De-obfuscating, Linear-Time Paste Guard + Guaranteed Teardown:**
   * `rules.json` patterns use bounded single-line character classes (`O(n)` linear execution—immune to quadratic ReDoS on 20,000-character inputs) and run automated `catches` self-tests on startup (failing closed on tamper/load error).
   * Inspects both raw clipboard text and a de-obfuscated pass (stripping zero-width characters `U+200B..U+200D`/`U+FEFF` and collapsing `\` / `` ` `` shell line continuations) to block root/system wipes, ClickFix PowerShell pipes (`irm ... | iex`), raw terminal `ESC`/control-byte **Pastejacking** (including `ESC [201~` bracketed-paste breakout), and **CVE-2021-42574 Trojan Source** bidirectional text overrides.
   * `try / finally` blocks guarantee releasing `Shift`/`AltGr` modifiers *and* sending the closing `ESC [201~` bracketed-paste sequence whenever `Stop (Esc)` aborts mid-paste so remote terminals never wedge.

### Residual Risks & Why Official Store Publication Reduces Net Risk (-1.0 Point Explained)
* **Regex Safeguard != Full Shell Parser (-0.7):** Paste Guard stops accidental destructive commands, ClickFix social engineering, and hidden Pastejacking bytes, but cannot prevent a determined authorized insider from rewording or Base64-encoding commands within the 20 KB cap. Keep VM OS permissions, AppLocker/sudo policies, and network egress controls as your hard security boundary.
* **Local Endpoint Trust (-0.3):** Like a physical keyboard, `clipboardRead` trusts the local workstation's clipboard when triggered by the user.
* **Why Public Store Distribution Reduces Net Risk:** Because HTML5 remote sessions must accept local keyboard input to function, server-side clipboard blocking cannot stop users from creating 10-line LLM Python/AutoHotkey/DevTools auto-typers or installing shady `<all_urls>` Web Store extensions. Publishing this audited, Bastion-scoped extension on official stores (Chrome Web Store, Edge Add-ons, and Firefox Add-ons) eliminates Shadow IT, keeps Browser Developer Mode disabled for end users, and keeps native two-way clipboard exfiltration closed.
