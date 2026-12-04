# CopyType Bastion `v0.1.0-beta.2`

**Because when Copy-Paste is blocked, you Copy-Type.**

> **Beta Release:** Core typing, draggable floating preview panel, progress bar, multi-line shell modes, and US/EU keyboard layouts are ready for testing.

**CopyType Bastion** is a lightweight browser extension for **Chrome, Microsoft Edge, and Firefox** that types text from your local clipboard directly into **Azure Bastion** HTML5 sessions (RDP & SSH) using simulated keystrokes.

> **Important:** CopyType Bastion **only works inside active Azure Bastion sessions** (`*.bastion.azure.com`). It stays completely inactive on all other websites.

---

### Why This Extension Was Made
When working on internet-isolated VMs through Azure Bastion, administrators frequently disable clipboard sharing for security compliance. Re-typing long PowerShell scripts, Linux commands, or LLM-generated snippets by hand is slow and error-prone. **CopyType Bastion** bridges your local clipboard to any active window inside the Bastion session (CLI, Notepad, RStudio, etc.) without changing VM security policies.

---

### Quick Install (Noob-Friendly)

1. **Download this repository:** Click the green **Code** button above $\rightarrow$ **Download ZIP**, and unzip the folder anywhere on your computer.
2. **Generate icons (first-time setup):** Open a terminal in the unzipped folder and run `node generate-icons.js` to create the PNG toolbar icons in `icons/`.
3. **Load into your browser:**
   * **Google Chrome:** Open `chrome://extensions`, turn on **Developer mode** (top-right toggle), click **Load unpacked**, and select the unzipped folder.
   * **Microsoft Edge:** Open `edge://extensions`, turn on **Developer mode** (left sidebar), click **Load unpacked**, and select the unzipped folder.
   * **Mozilla Firefox:** Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select the `manifest.json` file inside the unzipped folder.
4. **Pin the icon:** Click the puzzle-piece icon in your browser toolbar and pin **CopyType Bastion** for one-click access.

---

### How to Use

1. **Open an Azure Bastion Session:** Connect to your VM in your browser (`*.bastion.azure.com`). The extension activates **only** on Bastion tabs—the icon badge turns green (**ON**) and the draggable floating preview panel opens automatically.
2. **Click Inside the VM:** Place your cursor inside the remote terminal, Notepad, or app where you want the text typed.
3. **Copy & Copy-Type:** Copy your text locally (`Ctrl+C` or `Cmd+C`), click **Grab Clipboard** (or click the toolbar icon to show/hide the panel and pull the latest clipboard), and click **Copy-Type to VM**.
4. **Move, Minimize, or Stop:** Drag the panel by its top bar so it never blocks your screen, click **`–`** to shrink it into a small corner pill, or click **Stop** anytime to cancel typing.

---

### Settings & Options

To open **Settings**, **right-click the CopyType Bastion icon** in your browser toolbar and select **CopyType Bastion Settings** (or click the **`⚙`** gear icon on the floating panel):

* **Typing Speed (`0ms` – `100ms`):** Adjust keystroke delay (`0ms` for instant turbo typing, or `25ms–50ms` so slower remote sessions never drop characters).
* **Keyboard Layout:** Defaults to **US International** with full support for **US QWERTY, Dutch (NL), UK, German (QWERTZ), French (AZERTY), Spanish, and Nordic** keyboards.
* **Multi-Line / Shell Mode:** Switch between **Linux SSH (LF / Enter)**, **Linux SSH (Bracketed Block)**, **Windows CMD / PowerShell**, and **Soft Newline (`Shift+Enter`)**.
* **Auto-Open Preview Panel:** Choose whether the floating panel opens automatically on Bastion pages or waits until you click the toolbar icon.
* **Quick-Fire Mode:** Optional one-click mode where pressing the toolbar icon on a Bastion tab skips the preview panel, grabs your clipboard, and starts typing after a brief countdown.