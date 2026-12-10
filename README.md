# CopyType Bastion `v0.1.2-beta.4`

**Because when Copy-Paste is blocked, you Copy-Type.**

> **Beta Release:** Unidirectional clipboard typing (`Local -> VM`), Light & Dark mode, Paste Guard harmful-command blocking, 20,000-character security cap, dedicated `↵ Enter` (`CR/LF`) button, instant multi-trigger `Stop (Esc)`, Quick-Fire HUD, multi-line shell modes, and US/EU keyboard layouts across **Chrome, Edge, and Firefox**.

**CopyType Bastion** is a lightweight, zero-dependency browser extension for **Google Chrome, Microsoft Edge, and Mozilla Firefox** that types text from your local clipboard directly into **Azure Bastion** HTML5 sessions (RDP & SSH) using simulated keystrokes.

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
2. **Generate icons (optional if `icons/` is already present):** Run `node generate-icons.js` (uses only built-in Node.js standard libraries) to deterministically generate crisp `16px`, `32px`, `48px`, and `128px` PNG toolbar icons in `icons/`.
3. **Load into your browser:**
   * **Google Chrome:** Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the folder. *(ChromeOS Linux / Crostini tip: copy the folder into native ChromeOS `My Files/Downloads` before clicking **Load unpacked** so Chrome's service worker isn't affected by Crostini container sleep/FUSE reloads.)*
   * **Microsoft Edge:** Open `edge://extensions`, enable **Developer mode**, click **Load unpacked**, and select the folder.
   * **Mozilla Firefox (140+):** Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select `manifest.json`.
4. **Pin the icon:** Click the puzzle-piece icon in your browser toolbar and pin **CopyType Bastion**.

---

### How to Use

1. **Open an Azure Bastion Session:** Connect to your VM (`*.bastion.azure.com`). The toolbar badge turns green (**`ON`**) or blue (**`⚡`** in Quick-Fire mode), and the floating panel opens in the top-right corner (keeping the Windows RDP taskbar and clock clear).
2. **Click Inside the VM:** Place your cursor inside the remote terminal, Notepad, RStudio, or editor where text should be typed.
3. **Preview, Enter & Copy-Type (Max 20,000 Chars):**
   * **Clear & Grab:** Copy text locally (`Ctrl+C` / `Cmd+C`), click **Grab** to load it into the preview box, or **Clear** to empty the preview.
   * **`↵ Enter` (`CR/LF`):** Click **`↵ Enter`** anytime to send a native Return/Line-Feed directly into Linux SSH or Windows RDP without clicking back into the VM (`Shift+Click` sends `Shift+Enter`).
   * **Copy-Type (`Ctrl+Enter`):** Click **Copy-Type** (or press `Ctrl+Enter` / `Cmd+Enter` inside the preview box) to stream keystrokes into the VM. For files or scripts over 20,000 characters, use your workspace's official Airlock / Inbox.
4. **Light/Dark Theme & Draggable Position:** Click **`☀` / `☾`** in the panel header to switch between Light and Dark themes. Drag either the panel header or the minimized pill anywhere (position is remembered across sessions; double-click the header to reset to top-right).
5. **Instant Emergency Stop:** Halt typing immediately at any time by:
   * Clicking the red **`■ Stop (Esc)`** button in the panel or Quick-Fire top-right bar,
   * Pressing your physical **`Esc`** key,
   * Clicking the red **`Stop Typing (Esc)`** pill when minimized, or
   * Clicking the **CopyType Bastion** browser toolbar icon (shows red **`STOP`** while active).
6. **Harmful-Command Safeguard (Paste Guard):** Before typing (including Quick-Fire), CopyType checks clipboard text against bundled Linux and Windows rules in `rules.json`. Matches block typing and explain the risk category with examples (no override button). Note that pattern-based rules catch common destructive commands, not every altered or obfuscated variant.

---

### Settings & Options

Right-click the toolbar icon and select **CopyType Bastion Settings** (or click **`⚙`** / **`Speed: 25ms ⚙`** on the floating panel). All changes save automatically:

* **Appearance (`System` / `Light` / `Dark`):** Follows your OS theme automatically or pins Light or Dark mode across the floating panel, Settings, and Help Guide.
* **Typing Speed (`0ms` – `100ms`):** Adjust keystroke pacing (`25ms–50ms` prevents dropped keys on high-latency VMs; `0ms` turbo mode yields every frame so `Stop` remains instant).
* **Keyboard Layout & Auto-Detect:** Defaults to **US International**, with full support and hardware/locale detection for **US QWERTY, Dutch (NL), UK, German (QWERTZ), French (AZERTY), Spanish, and Nordic** keyboards.
* **Multi-Line / Shell Mode:** Includes an in-panel **`?`** tooltip guide and live description in Settings (see table below).
* **Auto-Open Preview Panel:** Automatically show the floating panel when opening a Bastion session, or keep it hidden until clicked.
* **Quick-Fire Mode:** One-click toolbar mode that reads your clipboard, shows a brief countdown with a floating **`Stop (Esc)`** bar, and types automatically. Oversized clipboards (> 20,000 chars) pause and open the preview panel instead of blind-typing a half-cut script.

---

### Why Are There 4 Multi-Line / Shell Modes? (Which One Should I Pick?)

Because CopyType simulates physical keystrokes rather than using a clipboard API, pressing a plain `Enter` key at every line break behaves differently depending on what application is active inside the VM (`vim` staircase-indents lines, Windows RDP consoles drop leading characters while scrolling prompts, and interactive REPLs/chat boxes submit line 1 before line 2 arrives).

| Mode | What It Sends | Best Used For | Watch Out For |
| :--- | :--- | :--- | :--- |
| **Windows CMD / PS (Default)** | Windows `Enter` (`CRLF`) + extra RDP settle pause | Windows RDP sessions: **PowerShell**, **CMD**, Notepad, VS Code, and RStudio scripts | Slightly slower on very long multi-line files due to the post-line settle pause that prevents dropped characters |
| **Linux SSH (LF / Enter)** | Standard `Enter` after each line | Running sequential commands in `bash` / `zsh` or plain text entry | Can cause cascading "staircase" auto-indent inside `vim` unless `:set paste` is enabled |
| **Linux SSH (Bracketed)** | Wraps block in `ESC [200~` … `ESC [201~` | Pasting scripts into `vim`, `neovim`, `nano`, `ipython`, or modern `bash`/`zsh` without staircase indenting or premature line-by-line execution | **Terminal only:** Desktop GUI apps (Notepad, browsers) don't understand ANSI escapes and will literally type `[200~` |
| **Soft (Shift+Enter)** | Holds `Shift + Enter` at each line break | Interactive prompts where bare `Enter` submits too early: **PowerShell PSReadLine**, Python/R REPLs, Jupyter, SQL consoles, or chat boxes *(click **`↵ Enter`** once at the end to execute)* | Plain editors that ignore `Shift+Enter` treat it like a normal newline |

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
| **Copying Harmful Commands** | **UNFILTERED** — Pastes destructive commands verbatim; newlines run immediately in shells | **UNFILTERED** — Blindly types raw clipboard/macros with no check, preview, or reliable stop | **GUARDED** — Paste Guard blocks common destructive Linux/Windows patterns fail-closed (no override) + editable preview & instant `Stop (Esc)` |
| **Browser Attack Surface** | None (native Azure feature) | **HIGH** — Broad `<all_urls>`, unsigned `.exe` tools, or Dev Mode | **LOW** — `*.bastion.azure.com` only; `connect-src 'self'`; zero deps |

#### Technical Controls (For CISOs, DPOs & TRE Security Officers)
1. **Unidirectional Data Flow (Zero Egress Risk):** Uses `clipboardRead` only—no `clipboardWrite`, `tabCapture`, `desktopCapture`, or canvas pixel inspection. Sensitive VM data still requires formal Outbox / Airlock approval to leave the environment.
2. **No External Network & Zero Persistence:** `manifest.json` restricts extension pages to `connect-src 'self'` solely so `background.js` can load the local `rules.json`; all external network destinations are blocked. Clipboard text is never written to `chrome.storage` or disk.
3. **Least-Privilege Host Scope:** Restricted exclusively to `https://*.bastion.azure.com/*`. Even `https://portal.azure.com/*` is excluded so the extension cannot touch Azure IAM or portal management blades.
4. **Bounded Ingress Impact (20,000-Character Cap):** Maximum misuse is typing unvetted scripts or small Base64 text into the VM. The hard **20,000-character limit** (~20 KB ceiling) combined with keystroke pacing makes bulk dataset or binary smuggling impractical, preserving the Airlock **Inbox** for file imports.
5. **Paste Guard & Mistake Prevention:** Bundled rules block common destructive Linux/Windows commands fail-closed (while allowing everyday commands like `Remove-Item .\temp.csv`), backed by an editable preview, oversized-clipboard Quick-Fire pause, guaranteed `Shift`/`AltGr` modifier release on abort, and an instant `AbortController` kill switch.

#### Why Official Publication (e.g., by anDREa / Organization) Reduces Net Risk
*"If we don't build it, users will do it anyway"* is normally a poor security argument—**except when client-side behavior cannot be technically blocked at the server boundary**. Because any remote session must accept local keystrokes to function, users can trivially create an AutoHotkey, AppleScript, Python `pyautogui`, or DevTools console auto-typer in two minutes with an LLM, or install random Web Store "auto-typers" requesting `<all_urls>` permissions.

Formally auditing, signing, and publishing an official extension (e.g., as a sanctioned **myDRE / anDREa** browser add-on) **reduces net security risk**:
* **Eliminates Shadow IT** and third-party extension malware on researcher workstations,
* **Removes Browser Developer Mode** (`Load unpacked`) once distributed via official browser stores or enterprise policy, and
* **Preserves the Airlock** by keeping native Bastion bidirectional clipboard sharing disabled.
