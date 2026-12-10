"use strict";
/**
 * src/keymap.ts — Physical Scancode & Dead-Key Resolver for US and European Keyboards
 *
 * Why this module exists:
 *  1. Scancode Translation: Azure Bastion RDP (via Apache Guacamole) maps browser `KeyboardEvent`s
 *     into remote OS keystrokes using physical key `code` (`KeyQ`, `Digit2`, `Minus`) + modifiers
 *     (`shiftKey`, `modifierAltGraph`) rather than trusting `event.key` alone. Without layout-aware
 *     scancodes, AZERTY (`fr`), QWERTZ (`de`), UK, Spanish, Dutch, and Nordic users get wrong symbols.
 *  2. Dead-Key Flushing: Layouts such as US International, Dutch, German, French, Spanish, and Nordic
 *     treat `'`, `"`, `` ` ``, `~`, `^`, `´`, and `¨` as "dead keys" that wait for a vowel (e.g., `' + e -> é`).
 *     `resolveKey()` sets `needsDeadKeySpace: true` so `content.ts` automatically follows the key with a
 *     `Space` press, outputting the literal quote/backtick/tilde required in code and shell commands.
 *  3. Prototype-Safe Lookups: Uses `Object.hasOwn()` on all character/layout dictionaries so arbitrary
 *     strings like `"constructor"` or `"__proto__"` never resolve to `Object.prototype` properties.
 */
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
                // QWERTZ swaps physical Y and Z keys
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
                // AZERTY swaps A/Q, Z/W, and places M on physical Semicolon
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
    // Baseline US QWERTY punctuation and whitespace scancodes used unless overridden by `LAYOUTS[id].overrides`.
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
    /**
     * Prototype-safe runtime type guard for `KeyboardLayoutId`.
     */
    function isValidLayoutId(value) {
        return typeof value === "string" && Object.hasOwn(LAYOUTS, value);
    }
    /**
     * Infers a likely keyboard layout from `navigator.languages` (BCP-47 locale tags).
     * Why: Firefox omits `navigator.keyboard` to prevent hardware fingerprinting, and QWERTY variants
     * like Dutch (`nl`) vs. US International (`us-intl`) share identical letter scancodes.
     */
    function inferLayoutFromLocale() {
        const langs = Array.isArray(navigator.languages) && navigator.languages.length
            ? navigator.languages
            : [navigator.language || ""];
        for (const raw of langs) {
            const tag = String(raw).toLowerCase();
            if (!tag)
                continue;
            if (tag.startsWith("nl"))
                return "nl";
            if (tag.startsWith("de"))
                return "de";
            if (tag.startsWith("fr"))
                return "fr";
            if (tag.startsWith("es"))
                return "es";
            if (tag === "en-gb" || tag === "en-ie" || tag.endsWith("-gb"))
                return "uk";
            if (/^(sv|da|nb|nn|no|fi)\b/.test(tag))
                return "nordic";
            if (tag === "en-us")
                return "us-intl";
        }
        return null;
    }
    /**
     * Detects the user's keyboard layout via Chromium's Web Keyboard API (`getLayoutMap()`),
     * gracefully falling back to browser locale (`navigator.languages`) or `"us-intl"`.
     */
    async function detectSystemLayoutDetailed() {
        try {
            if (navigator.keyboard && typeof navigator.keyboard.getLayoutMap === "function") {
                const map = await navigator.keyboard.getLayoutMap();
                const keyQ = map.get("KeyQ");
                const keyZ = map.get("KeyZ");
                const semi = map.get("Semicolon");
                const bracketL = map.get("BracketLeft");
                const backslash = map.get("Backslash");
                if (keyQ === "a")
                    return { layout: "fr", source: "hardware" };
                if (keyZ === "y")
                    return { layout: "de", source: "hardware" };
                if (semi === "ñ")
                    return { layout: "es", source: "hardware" };
                if (bracketL === "å" || semi === "ø" || semi === "ö") {
                    return { layout: "nordic", source: "hardware" };
                }
                if (backslash === "#")
                    return { layout: "uk", source: "hardware" };
                const localeMatch = inferLayoutFromLocale();
                if (localeMatch === "nl")
                    return { layout: "nl", source: "locale" };
                if (keyQ === "q" && keyZ === "z") {
                    return { layout: localeMatch || "us-intl", source: "hardware" };
                }
            }
        }
        catch {
            // Restricted context or unsupported browser; fall back to locale below.
        }
        const localeFallback = inferLayoutFromLocale();
        if (localeFallback) {
            return { layout: localeFallback, source: "locale" };
        }
        return { layout: "us-intl", source: "default" };
    }
    async function detectSystemLayout() {
        const res = await detectSystemLayoutDetailed();
        return res.layout;
    }
    /**
     * Resolves a single character into `{ key, code, shift, altGr?, needsDeadKeySpace }` for `content.ts`.
     */
    function resolveKey(char, layoutId = "us-intl") {
        const layout = isValidLayoutId(layoutId) ? LAYOUTS[layoutId] : LAYOUTS["us-intl"];
        const needsDeadKeySpace = layout.deadKeys.has(char);
        if (Object.hasOwn(layout.overrides, char)) {
            return { ...layout.overrides[char], key: char, needsDeadKeySpace };
        }
        if (Object.hasOwn(BASE_US, char)) {
            return { ...BASE_US[char], key: char, needsDeadKeySpace };
        }
        if (/^[a-z]$/.test(char)) {
            return { code: `Key${char.toUpperCase()}`, shift: false, key: char, needsDeadKeySpace: false };
        }
        if (/^[A-Z]$/.test(char)) {
            return { code: `Key${char}`, shift: true, key: char, needsDeadKeySpace: false };
        }
        if (/^[0-9]$/.test(char)) {
            return { code: `Digit${char}`, shift: false, key: char, needsDeadKeySpace: false };
        }
        // Non-ASCII / Unicode fallback (dispatched via `event.key` without physical scancode)
        return { code: "", shift: false, key: char, needsDeadKeySpace: false };
    }
    return { LAYOUTS, isValidLayoutId, detectSystemLayout, detectSystemLayoutDetailed, resolveKey };
})();
