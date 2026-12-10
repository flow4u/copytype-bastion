# CopyType Bastion `v0.1.1-beta.3`

**Because when Copy-Paste is blocked, you Copy-Type.**

> **Beta Release:** Unidirectional clipboard typing (`Local -> VM`), blocks configured patterns for common harmful commands, 20,000-character security cap, instant multi-trigger `Stop (Esc)`, draggable preview panel, Quick-Fire HUD, multi-line shell modes, and US/EU keyboard layouts.

**CopyType Bastion** is a lightweight, zero-dependency browser extension for **Chrome, Microsoft Edge, and Firefox** that types text from your local clipboard directly into **Azure Bastion** HTML5 sessions (RDP & SSH) using simulated keystrokes.

> **Strict Host Isolation:** CopyType Bastion **only runs inside active Azure Bastion sessions** (`https://*.bastion.azure.com/*`). It has zero permissions on `portal.azure.com` or any other website, makes no external network calls, and never stores clipboard contents.

---

### Why This Extension Was Made
In high-security environments and Trusted Research Environments (TREs) like **myDRE**, administrators disable clipboard sharing via Azure Bastion so sensitive data cannot be copied *out* of isolated VMs. Unfortunately, disabling the two-way clipboard also blocks researchers and engineers from pasting scripts, SQL queries, or commands *in*. **CopyType Bastion** restores convenient one-way `Local -> VM` snippet entry—up to **20,000 characters**—without weakening VM egress policies.

---

### Quick Install & Self-Build from Source

Because CopyType Bastion uses plain, unminified JavaScript with **zero external npm dependencies**, anyone (including security teams) can inspect and build it in seconds:

1. **Clone or download this repository:**
   * Repository: [https://github.com/flow4u/copytype-bastion](https://github.com/flow4u/copytype-bastion)
   * Click the green **Code** button $\rightarrow$ **Download ZIP** (or `git clone https://github.com/flow4u/copytype-bastion.git`).
2. **Generate icons (optional if `icons/` is already present):** Run `node generate-icons.js` (uses only built-in Node.js standard libraries) to deterministically generate the PNG toolbar icons in `icons/`.
3. **Load into your browser:**
   * **Google Chrome:** Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the folder.
   * **Microsoft Edge:** Open `edge://extensions`, enable **Developer mode**, click **Load unpacked**, and select the folder.
   * **Mozilla Firefox:** Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select `manifest.json`.
4. **Pin the icon:** Click the puzzle-piece icon in your browser toolbar and pin **CopyType Bastion**.

---

### How to Use

1. **Open an Azure Bastion Session:** Connect to your VM (`*.bastion.azure.com`). The toolbar badge turns green (**`ON`**) or blue (**`⚡`** in Quick-Fire mode).
2. **Click Inside the VM:** Place your cursor inside the remote terminal, Notepad, RStudio, or editor where text should be typed.
3. **Copy & Copy-Type (Max 20,000 Chars):** Copy text locally (`Ctrl+C` / `Cmd+C`), click **Grab Clipboard**, inspect or edit the preview, and click **Copy-Type to VM**. For files or large scripts over 20,000 characters, use your workspace's official Airlock / Inbox.
4. **Instant Emergency Stop:** Halt typing immediately at any time by:
   * Clicking the red **`Stop (Esc)`** button in the panel or Quick-Fire top-right bar,
   * Pressing your physical **`Esc`** key,
   * Clicking the red **`Stop Typing (Esc)`** corner pill when minimized, or
   * Clicking the **CopyType Bastion** browser toolbar icon (shows red **`STOP`** while active).
5. **Harmful-command safeguard:** Before typing (including Quick-Fire), CopyType checks the text against its bundled Linux and Windows command rules. If a rule matches, typing is blocked and a warning identifies the risk category and example commands. There is no override button. This protects against commands covered by the rules, not every harmful command or altered/obfuscated version.

---

### Settings & Options

Right-click the toolbar icon and select **CopyType Bastion Settings** (or click **`⚙`** on the floating panel):

* **Typing Speed (`0ms` – `100ms`):** Adjust keystroke pacing (`25ms–50ms` prevents dropped keys on high-latency VMs; `0ms` turbo mode yields every frame so `Stop` remains instant).
* **Keyboard Layout:** Defaults to **US International**, with full support for **US QWERTY, Dutch (NL), UK, German (QWERTZ), French (AZERTY), Spanish, and Nordic** keyboards.
* **Multi-Line / Shell Mode:** Switch between **Linux SSH (LF / Enter)**, **Linux SSH (Bracketed Block)**, **Windows CMD / PowerShell**, and **Soft Newline (`Shift+Enter`)**.
* **Auto-Open Preview Panel:** Automatically show the floating panel when opening a Bastion session, or keep it hidden until clicked.
* **Quick-Fire Mode:** One-click toolbar mode that reads your clipboard, shows a brief countdown with a floating **`Stop (Esc)`** bar, and types automatically. If your clipboard exceeds **20,000 characters**, Quick-Fire safely pauses and opens the preview panel instead of blind-typing a half-cut script.

---

### Security Impact Assessment (SIA)

#### Plain-English Summary (For Researchers & Non-Technical Stakeholders)
* **Why normal Copy/Paste is blocked:** Native Bastion clipboard sharing is a **two-way pipe (`Local <-> VM`)**. Enabling it lets users copy sensitive patient, clinical, or GDPR-regulated data *out* of the secure VM onto an unmanaged laptop, bypassing the **Outbox / Airlock** review.
* **Why CopyType Bastion is different:** It acts like **"robot fingers"** pressing keys on your local keyboard **inward only (`Local -> VM`)**. Because it only simulates keystrokes into the browser tab, **it is physically incapable of copying files, clipboard data, or screen contents out of the VM.**

#### Risk Comparison

| Dimension | Native Bastion Clipboard | Unmanaged DIY Tools (Shadow IT) | CopyType Bastion (Audited / Official) |
| :--- | :--- | :--- | :--- |
| **Direction** | Bidirectional (`Local <-> VM`) | `Local -> VM` *(unless malicious)* | **Strictly Unidirectional (`Local -> VM`)** |
| **Data Exfiltration (Egress)** | **HIGH** — Instant bulk copy out of VM, bypassing Outbox | **MED–HIGH** — Shady add-ons/macros can scrape screens or log keys | **NONE** — Cannot read VM clipboard, files, or `<canvas>` pixels |
| **Data Entry (Ingress)** | Unlimited instant paste | Unbounded script/macro injection | **Hard-capped at 20,000 chars** (~1.5–2.5 KB/min at `25ms`) |
| **Browser Attack Surface** | None (native Azure feature) | **HIGH** — Broad `<all_urls>`, unsigned `.exe` tools, or Dev Mode | **LOW** — `*.bastion.azure.com` only; `connect-src 'self'`; zero deps |

#### Technical Controls (For CISOs, DPOs & TRE Security Officers)
1. **Unidirectional Data Flow (Zero Egress Risk):** Uses `clipboardRead` only—no `clipboardWrite`, `tabCapture`, `desktopCapture`, or canvas pixel inspection. Sensitive VM data still requires formal Outbox / Airlock approval to leave the environment.
2. **No External Network & Zero Persistence:** `manifest.json` permits extension pages to connect only to their own origin (`connect-src 'self'`) so the service worker can read the bundled `rules.json`; no external network access is allowed. Clipboard text is never written to `chrome.storage` or disk.
3. **Least-Privilege Host Scope:** Restricted exclusively to `https://*.bastion.azure.com/*`. Even `https://portal.azure.com/*` is excluded so the extension cannot touch Azure IAM or portal management blades.
4. **Bounded Ingress Impact (20,000-Character Cap):** Maximum misuse is typing unvetted scripts or small Base64 text into the VM. The hard **20,000-character limit** (~20 KB ceiling) combined with keystroke pacing makes bulk dataset or binary smuggling impractical, preserving the Airlock **Inbox** for file imports.
5. **Harmful-command safeguards:** Before any typing, including Quick-Fire, clipboard text is checked against bundled patterns for common destructive Linux and Windows commands (including recursive system deletion, disk wipes/formats, fork bombs, and critical system changes). A match blocks typing and displays the rule's target and examples; failure to load or validate the rules also blocks typing.
6. **Operational Mistake Prevention:** Editable preview panel by default, explicit warning when input exceeds 20,000 characters, Quick-Fire safeguard against blind-typing truncated scripts, guaranteed release of `Shift`/`AltGr` modifiers on abort, and an instant `AbortController` kill switch.

These are pattern-based safeguards, not a complete command analyzer or VM security boundary. They may not recognize every dangerous command, especially modified or obfuscated variants; users and security teams should continue to review commands before running them.

#### Why Official Publication (e.g., by anDREa / Organization) Reduces Net Risk
*"If we don't build it, users will do it anyway"* is normally a poor security argument—**except when client-side behavior cannot be technically blocked at the server boundary**. Because any remote session must accept local keystrokes to function, users can trivially create an AutoHotkey, AppleScript, Python `pyautogui`, or DevTools console auto-typer in two minutes with an LLM, or install random Web Store "auto-typers" requesting `<all_urls>` permissions.

Formally auditing, signing, and publishing an official extension (e.g., as a sanctioned **myDRE / anDREa** browser add-on) **reduces net security risk**:
* **Eliminates Shadow IT** and third-party extension malware on researcher workstations,
* **Removes Browser Developer Mode** (`Load unpacked`) once distributed via official browser stores or enterprise policy, and
* **Preserves the Airlock** by keeping native Bastion bidirectional clipboard sharing disabled.
