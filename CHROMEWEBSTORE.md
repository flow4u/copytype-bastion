# Chrome Web Store Listing — CopyType Bastion

> Last Updated: 2026-12-10

## Store Listing

**Extension Name** [REQUIRED]
CopyType Bastion

**Short Description** [REQUIRED]
Because when Copy-Paste is blocked, you Copy-Type. Types clipboard text into Azure Bastion HTML5 RDP & SSH sessions.

**Detailed Description** [REQUIRED]
Types text from your local clipboard directly into Azure Bastion browser-based RDP and SSH sessions when two-way clipboard sharing is disabled.

KEY FEATURES
• Strictly one-way typing (Local to VM) — keeps secure workspace data-export rules intact while eliminating manual re-typing of scripts, queries, and passwords
• Editable Clipboard Preview (up to 20,000 characters) — review, edit, or hide text behind a privacy shield before sending a single keystroke, with automatic password/key masking and automatic post-typing cleanup
• Destructive-command safety net (Paste Guard) — blocks common accidental disk wipes, root deletes, and hidden terminal control characters before typing starts
• 4 Multi-Line & Shell Modes — tailored line-break handling for Windows PowerShell/CMD, Linux SSH terminals, terminal editors (vim/nano), and interactive REPLs or chat prompts
• 8 Keyboard Layouts with Auto-Detect — accurate punctuation and dead-key handling for US International, US QWERTY, Dutch, UK, German (QWERTZ), French (AZERTY), Spanish, and Nordic keyboards
• Instant Emergency Stop — halt typing immediately at any moment with Esc, the red Stop button, the minimized pill, or the browser toolbar icon
• Quick-Fire Mode — optional one-click toolbar typing with a configurable countdown (double-click the toolbar icon anytime to show or hide the preview panel)
• Light, Dark, and System themes — draggable, minimizable panel positioned out of the way of your remote taskbar

HOW TO USE
1. Open your Azure Bastion Windows RDP or Linux SSH session in the browser.
2. Copy text on your computer, then click Grab (or paste/edit directly inside the floating preview box).
3. Click inside the remote terminal, editor, or application where you want text typed, and click Copy-Type (or press Ctrl+Enter).
4. Need to stop mid-stream? Press Esc or click Stop at any time.

PRIVACY & SECURITY
CopyType Bastion activates exclusively on active Azure Bastion session pages (*.bastion.azure.com). It has no access to any other websites, makes zero internet connections, and never saves or transmits your clipboard text. Only your UI preferences (such as typing speed, keyboard layout, and theme) are saved in your browser settings.

PERMISSIONS EXPLAINED
• Access to *.bastion.azure.com — displays the floating typing panel and types keystrokes inside your active Azure Bastion session window.
• Read data you copy and paste — reads your local clipboard only when you open the panel, click Grab, or trigger Quick-Fire on an Azure Bastion tab.
• Storage — remembers your preferred typing speed, keyboard layout, shell mode, theme, and panel position.
• Context Menus — adds quick links to Settings and the User Guide when right-clicking the toolbar icon.

SUPPORT & SOURCE CODE
Open-source and auditable: https://github.com/flow4u/copytype-bastion
Questions or bug reports: https://github.com/flow4u/copytype-bastion/issues

Version 0.1.2 (beta.4) — Added Light/Dark/System themes, editable clipboard preview, Windows CMD/PowerShell default shell mode with contextual guidance, dedicated Enter button, and expanded Paste Guard protection.

**Category** [REQUIRED]
Developer Tools

**Single Purpose** [REQUIRED]
Types text from the user's local clipboard as simulated keystrokes into active Azure Bastion HTML5 RDP and SSH sessions.

**Primary Language** [REQUIRED]
English

---

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready | `icons/icon-128.png` |
| Screenshot 1 [REQUIRED] | 1280×800 or 640×400 | ⬜ Not created | |
| Screenshot 2 [RECOMMENDED] | 1280×800 or 640×400 | ⬜ Not created | |
| Screenshot 3 [RECOMMENDED] | 1280×800 or 640×400 | ⬜ Not created | |
| Small Promo Tile [RECOMMENDED] | 440×280 | ⬜ Not created | |

### Screenshot Notes
1. **Screenshot 1 (1280×800):** Floating CopyType Bastion panel open in top-right of an Azure Bastion Windows RDP PowerShell / RStudio session showing editable Clipboard Preview, `↵ Enter`, and `Copy-Type`.
2. **Screenshot 2 (1280×800):** Side-by-side Light Mode & Dark Mode Settings page (`options.html`) highlighting Typing Speed, Keyboard Layout Auto-Detect, and Multi-Line / Shell Mode guidance.
3. **Screenshot 3 (1280×800):** Paste Guard safety dialog blocking a destructive command before any keystroke reaches the VM.

---

## Permissions Justification

| Permission | Type | Justification |
|------------|------|---------------|
| `clipboardRead` | permissions | Reads text from the user's local clipboard when the user clicks "Grab", opens the preview panel, or triggers Quick-Fire inside an Azure Bastion tab so the text can be typed into the remote VM. |
| `storage` | permissions | Saves user preferences (typing delay, keyboard layout, multi-line mode, light/dark theme, Quick-Fire toggle) across sessions and remembers the floating panel's screen coordinates locally. |
| `scripting` | permissions | Refreshes the in-page floating panel on already-open `*.bastion.azure.com` tabs immediately after the extension is installed or updated so users do not lose their active remote session. |
| `contextMenus` | permissions | Adds "CopyType Bastion Settings" and "Help, SIA & User Guide" shortcuts when right-clicking the extension's toolbar icon. |
| `https://*.bastion.azure.com/*` | host_permissions | Injects the floating preview panel and dispatches simulated keyboard events exclusively inside active Azure Bastion HTML5 RDP and SSH session frames. |

---

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** No *(Clipboard text never leaves the browser tab; only non-personal UI settings are synced via browser storage sync).*

| Data Type | Collected? | Transmitted Off-Device? | Purpose | Shared with Third Parties? |
|-----------|-----------|------------------------|---------|---------------------------|
| Personally identifiable info | No | No | N/A | No |
| Health info | No | No | N/A | No |
| Financial info | No | No | N/A | No |
| Authentication info | No | No | N/A | No |
| Personal communications | No | No | N/A | No |
| Location | No | No | N/A | No |
| Web history | No | No | N/A | No |
| User activity | No | No | N/A | No |
| Website content | No | No | N/A | No |

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

---

## Privacy Policy

**Privacy Policy URL** [REQUIRED]
*(Host the policy text below on GitHub Pages or in a public document in `https://github.com/flow4u/copytype-bastion` and paste the live URL in the Developer Dashboard.)*

```markdown
# Privacy Policy for CopyType Bastion

Last updated: December 10, 2026

CopyType Bastion does not collect, log, sell, or transmit any personal data, clipboard contents, browsing history, or remote session content.

## Clipboard Data
When you use CopyType Bastion on an active Azure Bastion page (`https://*.bastion.azure.com/*`), your clipboard text is read solely in temporary browser memory to display in the local preview box and simulate keystrokes into your active remote session. Clipboard text is never saved to disk, never written to browser storage, and never sent over the network.

## User Preferences
CopyType Bastion stores only your non-personal configuration choices (typing speed delay, keyboard layout selection, multi-line shell mode, light/dark theme preference, Quick-Fire toggle, and floating panel position) using the browser's built-in extension storage (`storage.sync` and `storage.local`). If browser sync is enabled in your browser profile, your browser vendor (Google, Microsoft, or Mozilla) syncs those preference settings across your signed-in devices under their respective privacy policies.

## Network & Third-Party Services
CopyType Bastion makes zero external network requests and uses no analytics, telemetry, cookies, or third-party services.

## Contact
For privacy questions or security inquiries, open an issue at https://github.com/flow4u/copytype-bastion/issues.
```

---

## Distribution

**Distribution Policy**: Published and distributed **exclusively via official browser stores** (Chrome Web Store, Microsoft Edge Add-ons, Mozilla Firefox Add-ons) so end users never enable unpacked Browser Developer Mode.
**Visibility**: Public
**Regions**: All regions

## Developer Info

**Publisher Name** [REQUIRED]
*(Fill in publisher / organization name before submission)*

**Contact Email** [REQUIRED]
*(Fill in monitored developer/security contact email before submission)*

**Support URL** [RECOMMENDED]
https://github.com/flow4u/copytype-bastion/issues

**Homepage URL** [RECOMMENDED]
https://github.com/flow4u/copytype-bastion

---

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| `0.1.2` (`0.1.2-beta.4`) | 2026-12-10 | Strict TypeScript rewrite, closed Shadow DOM & IPC security hardening, Light/Dark/System themes, editable preview, Windows CMD/PS default mode, dedicated Enter button, and expanded Paste Guard rules. | Draft |
