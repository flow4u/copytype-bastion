/**
 * src/types.d.ts — Shared Ambient Type Definitions for CopyType Bastion
 *
 * Centralizes all domain types, IPC message contracts, Paste Guard schemas, and minimal
 * cross-browser WebExtension (`chrome` / `browser`) + modern Web Platform interfaces so
 * every file compiles under `strict: true` without any external runtime dependencies.
 */

// --- User Settings & Domain Enumerations ---

type ThemeMode = "system" | "light" | "dark";
type EffectiveScheme = "light" | "dark";

type NewlineMode =
  | "windows-crlf"
  | "linux-lf"
  | "linux-bracketed"
  | "soft-shift-enter";

type KeyboardLayoutId =
  | "us-intl"
  | "us"
  | "nl"
  | "uk"
  | "de"
  | "fr"
  | "es"
  | "nordic";

interface ExtensionSettings {
  typingDelayMs: number;
  keyboardLayout: KeyboardLayoutId;
  newlineMode: NewlineMode;
  autoShowPanel: boolean;
  keepPreviewAfterTyping: boolean;
  quickFire: boolean;
  quickFireCountdownSec: number;
  theme: ThemeMode;
}

interface PanelPosition {
  left: number;
  top: number;
}

// --- Keymap & Scancode Resolution ---

interface KeyOverrideSpec {
  code: string;
  shift?: boolean;
  altGr?: boolean;
  ctrl?: boolean;
  alt?: boolean;
}

interface KeySpec extends KeyOverrideSpec {
  key: string;
  keyCode?: number;
}

interface ResolvedKeySpec extends KeySpec {
  needsDeadKeySpace: boolean;
}

interface KeyboardLayoutDefinition {
  name: string;
  deadKeys: Set<string>;
  overrides: Record<string, KeyOverrideSpec>;
}

type LayoutDetectionSource = "hardware" | "locale" | "default";

interface LayoutDetectionResult {
  layout: KeyboardLayoutId;
  source: LayoutDetectionSource;
}

interface BastionKeymapAPI {
  LAYOUTS: Record<KeyboardLayoutId, KeyboardLayoutDefinition>;
  isValidLayoutId(value: unknown): value is KeyboardLayoutId;
  detectSystemLayout(): Promise<KeyboardLayoutId>;
  detectSystemLayoutDetailed(): Promise<LayoutDetectionResult>;
  resolveKey(char: string, layoutId?: KeyboardLayoutId): ResolvedKeySpec;
}

// --- Theme Controller API ---

interface CopyTypeThemeAPI {
  normalizeTheme(value: unknown): ThemeMode;
  getSystemScheme(): EffectiveScheme;
  resolveEffectiveScheme(theme: unknown): EffectiveScheme;
  applyThemeToDocument(theme: unknown): void;
  computeToggledTheme(currentTheme: unknown): ThemeMode;
}

// --- Paste Guard (`rules.json`) Schema ---

type RuleOS = "linux" | "windows" | "any";
type SafetyRuleFlags = "" | "i" | "m" | "im";

interface PasteGuardRule {
  os: RuleOS;
  target: string;
  flags: SafetyRuleFlags;
  pattern: string;
  catches: string[];
}

interface PasteGuardConfig {
  version?: string;
  rules: PasteGuardRule[];
}

interface CompiledPasteGuardRule extends PasteGuardRule {
  regex: RegExp;
}

interface MatchedPasteGuardRule extends CompiledPasteGuardRule {
  warningExamples: string[];
}

// --- Discriminated Union for Extension IPC (`runtime.sendMessage` / `tabs.sendMessage`) ---

type ExtensionMessage =
  | { action: "PING_BASTION" }
  | { action: "STOP_TYPING" }
  | { action: "TOOLBAR_CLICK"; settings?: Partial<ExtensionSettings> }
  | { action: "TOGGLE_PANEL"; settings?: Partial<ExtensionSettings> }
  | { action: "QUICK_FIRE_TYPE"; settings?: Partial<ExtensionSettings> }
  | { action: "OPEN_SETTINGS" }
  | { action: "OPEN_HELP" }
  | { action: "GET_PASTE_RULES" }
  | { action: "BASTION_READY" }
  | { action: "TYPING_STATE_CHANGED"; busy: boolean }
  | { action: "BROADCAST_STOP" };

interface ExtensionMessageResponse {
  ok?: boolean;
  ready?: boolean;
  busy?: boolean;
  stopped?: boolean;
  visible?: boolean;
  started?: boolean;
  rules?: PasteGuardRule[];
}

// --- Minimal Cross-Browser WebExtension API (`chrome` / `browser`) ---

interface ExtensionTab {
  id?: number;
  url?: string;
  windowId?: number;
}

interface MessageSender {
  id?: string;
  tab?: ExtensionTab;
  frameId?: number;
  url?: string;
}

interface StorageChange<T = unknown> {
  oldValue?: T;
  newValue?: T;
}

interface StorageArea {
  get<T extends Record<string, unknown>>(
    keys?: T | string | string[] | null
  ): Promise<T>;
  set(items: Record<string, unknown>): Promise<void>;
}

interface ContextMenuCreateProperties {
  id: string;
  title: string;
  contexts: Array<"action" | "all" | "page">;
}

interface ContextMenuClickInfo {
  menuItemId: string | number;
}

interface TabChangeInfo {
  status?: string;
  url?: string;
}

interface WebExtensionAPI {
  runtime: {
    id?: string;
    getURL(path: string): string;
    openOptionsPage(): Promise<void>;
    sendMessage(message: ExtensionMessage): Promise<ExtensionMessageResponse>;
    onInstalled: {
      addListener(callback: () => void | Promise<void>): void;
    };
    onMessage: {
      addListener(
        callback: (
          message: Partial<ExtensionMessage> | undefined,
          sender: MessageSender,
          sendResponse: (response: ExtensionMessageResponse) => void
        ) => boolean | void
      ): void;
    };
  };
  storage: {
    sync: StorageArea;
    local?: StorageArea;
    onChanged: {
      addListener(
        callback: (
          changes: Record<string, StorageChange>,
          areaName?: string
        ) => void | Promise<void>
      ): void;
    };
  };
  tabs: {
    get(tabId: number): Promise<ExtensionTab>;
    query(queryInfo: {
      active?: boolean;
      currentWindow?: boolean;
      url?: string | string[];
    }): Promise<ExtensionTab[]>;
    create(createProperties: { url: string }): Promise<ExtensionTab>;
    sendMessage(
      tabId: number,
      message: ExtensionMessage
    ): Promise<ExtensionMessageResponse>;
    onActivated: {
      addListener(callback: (activeInfo: { tabId: number }) => void): void;
    };
    onUpdated: {
      addListener(
        callback: (tabId: number, changeInfo: TabChangeInfo) => void
      ): void;
    };
  };
  action: {
    setBadgeText(details: { tabId?: number; text: string }): Promise<void>;
    setBadgeBackgroundColor(details: {
      tabId?: number;
      color: string;
    }): Promise<void>;
    onClicked: {
      addListener(
        callback: (tab: ExtensionTab) => void | Promise<void>
      ): void;
    };
  };
  scripting: {
    executeScript(injection: {
      target: { tabId: number; allFrames?: boolean };
      func?: () => unknown;
      files?: string[];
    }): Promise<Array<{ result?: unknown }>>;
  };
  contextMenus: {
    removeAll(callback?: () => void): void;
    create(createProperties: ContextMenuCreateProperties): void;
    onClicked: {
      addListener(
        callback: (info: ContextMenuClickInfo) => void | Promise<void>
      ): void;
    };
  };
}

declare const chrome: WebExtensionAPI;
declare const browser: WebExtensionAPI | undefined;

// --- Modern Web Platform Extensions (Scheduler API, Web Keyboard API, KeyboardEventInit) ---

interface KeyboardLayoutMap {
  get(key: string): string | undefined;
}

interface NavigatorKeyboard {
  getLayoutMap(): Promise<KeyboardLayoutMap>;
}

interface Navigator {
  keyboard?: NavigatorKeyboard;
}

interface Scheduler {
  yield?(): Promise<void>;
}

interface Window {
  BastionKeymap: BastionKeymapAPI;
  CopyTypeTheme?: CopyTypeThemeAPI;
  __COPYTYPE_BASTION_READY__?: boolean;
  scheduler?: Scheduler;
}

interface KeyboardEventInit {
  modifierAltGraph?: boolean;
}

interface PopoverToggleEvent extends Event {
  newState?: "open" | "closed";
  oldState?: "open" | "closed";
}
