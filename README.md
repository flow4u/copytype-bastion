# CopyType Bastion `v0.1.0-beta.2`

**Because when Copy-Paste is blocked, you Copy-Type.**

> **Beta Release:** Core typing, draggable floating preview panel, progress bar, multi-line shell modes, and US/EU keyboard layouts are ready for testing.

**CopyType Bastion** is a lightweight browser extension for **Chrome, Microsoft Edge, and Firefox** that types text from your local clipboard directly into **Azure Bastion** HTML5 sessions (RDP & SSH) using simulated keystrokes.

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
4. **Pin the icon:** Click the puzzle-piece icon in your browser toolbar and pin **CopyType Bastion