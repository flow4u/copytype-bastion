// Maps characters to physical key codes, Shift, and AltGr modifiers across US & EU layouts
window.BastionKeymap = (() => {
  const LAYOUTS = {
    "us-intl": {
      name: "US International (Default)",
      deadKeys: new Set(["'", '"', "`", "~", "^"]),
      overrides: {}
    },
    "us": {
      name: "US QWERTY",
      deadKeys: new Set(),
      overrides: {}
    },
    "nl": {
      name: "Dutch (Netherlands)",
      deadKeys: new Set(["'", '"', "`", "~", "^"]),
      overrides: {
        "@": { code: "Digit2", shift: true },
        "€": { code: "Digit5", altGr: true }
      }
    },
    "uk": {
      name: "United Kingdom (UK)",
      deadKeys: new Set(),
      overrides: {
        '"': { code: "Digit2", shift: true },
        "£": { code: "Digit3", shift: true },
        "@": { code: "Quote", shift: true },
        "~": { code: "Backslash", shift: true },
        "#": { code: "Backslash", shift: false },
        "\\": { code: "IntlBackslash", shift: false },
        "|": { code: "IntlBackslash", shift: true }
      }
    },
    "de": {
      name: "German (QWERTZ)",
      deadKeys: new Set(["^", "`", "´"]),
      overrides: {
        "y": { code: "KeyZ", shift: false },
        "Y": { code: "KeyZ", shift: true },
        "z": { code: "KeyY", shift: false },
        "Z": { code: "KeyY", shift: true },
        "@": { code: "KeyQ", altGr: true },
        "\\": { code: "Minus", altGr: true },
        "{": { code: "Digit7", altGr: true },
        "[": { code: "Digit8", altGr: true },
        "]": { code: "Digit9", altGr: true },
        "}": { code: "Digit0", altGr: true },
        "|": { code: "IntlBackslash", altGr: true },
        "~": { code: "BracketRight", altGr: true },
        "/": { code: "Digit7", shift: true },
        "(": { code: "Digit8", shift: true },
        ")": { code: "Digit9", shift: true },
        "=": { code: "Digit0", shift: true },
        "?": { code: "Minus", shift: true },
        ":": { code: "Period", shift: true },
        ";": { code: "Comma", shift: true },
        "-": { code: "Slash", shift: false },
        "_": { code: "Slash", shift: true }
      }
    },
    "fr": {
      name: "French (AZERTY)",
      deadKeys: new Set(["^", "¨"]),
      overrides: {
        "a": { code: "KeyQ", shift: false },
        "A": { code: "KeyQ", shift: true },
        "q": { code: "KeyA", shift: false },
        "Q": { code: "KeyA", shift: true },
        "z": { code: "KeyW", shift: false },
        "Z": { code: "KeyW", shift: true },
        "w": { code: "KeyZ", shift: false },
        "W": { code: "KeyZ", shift: true },
        "m": { code: "Semicolon", shift: false },
        "M": { code: "Semicolon", shift: true },
        "@": { code: "Digit0", altGr: true },
        "#": { code: "Digit3", altGr: true },
        "{": { code: "Digit4", altGr: true },
        "[": { code: "Digit5", altGr: true },
        "|": { code: "Digit6", altGr: true },
        "\\": { code: "Digit8", altGr: true },
        "]": { code: "Minus", altGr: true },
        "}": { code: "Equal", altGr: true },
        "/": { code: "Period", shift: true },
        ".": { code: "Comma", shift: true },
        ";": { code: "Comma", shift: false },
        ":": { code: "Period", shift: false }
      }
    },
    "es": {
      name: "Spanish (QWERTY)",
      deadKeys: new Set(["´", "`", "^", "¨"]),
      overrides: {
        "@": { code: "Digit2", altGr: true },
        "#": { code: "Digit3", altGr: true },
        "~": { code: "Digit4", altGr: true },
        "\\": { code: "Backquote", altGr: true },
        "|": { code: "Digit1", altGr: true },
        "{": { code: "Quote", altGr: true },
        "}": { code: "Backslash", altGr: true },
        "[": { code: "BracketLeft", altGr: true },
        "]": { code: "BracketRight", altGr: true },
        "/": { code: "Digit7", shift: true },
        "(": { code: "Digit8", shift: true },
        ")": { code: "Digit9", shift: true },
        "=": { code: "Digit0", shift: true },
        "-": { code: "Slash", shift: false },
        "_": { code: "Slash", shift: true }
      }
    },
    "nordic": {
      name: "Nordic (SE / NO / DK / FI)",
      deadKeys: new Set(["´", "`", "^", "~", "¨"]),
      overrides: {
        "@": { code: "Digit2", altGr: true },
        "£": { code: "Digit3", altGr: true },
        "$": { code: "Digit4", altGr: true },
        "{": { code: "Digit7", altGr: true },
        "[": { code: "Digit8", altGr: true },
        "]": { code: "Digit9", altGr: true },
        "}": { code: "Digit0", altGr: true },
        "\\": { code: "Minus", altGr: true },
        "|": { code: "IntlBackslash", altGr: true },
        "~": { code: "BracketRight", altGr: true },
        "/": { code: "Digit7", shift: true },
        "(": { code: "Digit8", shift: true },
        ")": { code: "Digit9", shift: true },
        "=": { code: "Digit0", shift: true },
        "-": { code: "Slash", shift: false },
        "_": { code: "Slash", shift: true }
      }
    }
  };

  const BASE_US = {
    " ": { code: "Space", shift: false },
    "\t": { code: "Tab", shift: false },
    "!": { code: "Digit1", shift: true },
    "@": { code: "Digit2", shift: true },
    "#": { code: "Digit3", shift: true },
    "$": { code: "Digit4", shift: true },
    "%": { code: "Digit5", shift: true },
    "^": { code: "Digit6", shift: true },
    "&": { code: "Digit7", shift: true },
    "*": { code: "Digit8", shift: true },
    "(": { code: "Digit9", shift: true },
    ")": { code: "Digit0", shift: true },
    "-": { code: "Minus", shift: false },
    "_": { code: "Minus", shift: true },
    "=": { code: "Equal", shift: false },
    "+": { code: "Equal", shift: true },
    "[": { code: "BracketLeft", shift: false },
    "{": { code: "BracketLeft", shift: true },
    "]": { code: "BracketRight", shift: false },
    "}": { code: "BracketRight", shift: true },
    "\\": { code: "Backslash", shift: false },
    "|": { code: "Backslash", shift: true },
    ";": { code: "Semicolon", shift: false },
    ":": { code: "Semicolon", shift: true },
    "'": { code: "Quote", shift: false },
    '"': { code: "Quote", shift: true },
    "`": { code: "Backquote", shift: false },
    "~": { code: "Backquote", shift: true },
    ",": { code: "Comma", shift: false },
    "<": { code: "Comma", shift: true },
    ".": { code: "Period", shift: false },
    ">": { code: "Period", shift: true },
    "/": { code: "Slash", shift: false },
    "?": { code: "Slash", shift: true }
  };

  async function detectSystemLayout() {
    try {
      if (navigator.keyboard && navigator.keyboard.getLayoutMap) {
        const map = await navigator.keyboard.getLayoutMap();
        const keyQ = map.get("KeyQ");
        const keyZ = map.get("KeyZ");
        if (keyQ === "a") return "fr";
        if (keyZ === "y") return "de";
      }
    } catch {
      // Silently default to US International if restricted
    }
    return "us-intl";
  }

  function resolveKey(char, layoutId = "us-intl") {
    const layout = LAYOUTS[layoutId] || LAYOUTS["us-intl"];
    const needsDeadKeySpace = layout.deadKeys.has(char);

    if (layout.overrides[char]) {
      return { ...layout.overrides[char], key: char, needsDeadKeySpace };
    }
    if (BASE_US[char]) {
      return { ...BASE_US[char], key: char, needsDeadKeySpace };
    }
    if (/^[a-z]$/.test(char)) {
      return { code: `Key${char.toUpperCase()}`, shift: false, key: char, needsDeadKeySpace: false };
    }
    if (/^[A-Z]$/.test(char)) {
      return { code: `Key${char}`, shift: true, key: char, needsDeadKeySpace: false }; } if (/^[0-9]$/.test(char)) { return { code: `Digit${char}`, shift: false, key: char, needsDeadKeySpace: false };
    }
    return { code: "", shift: false, key: char, needsDeadKeySpace: false };
  }

  return { LAYOUTS, detectSystemLayout, resolveKey };
})();