const isMac = /Mac|iP(?:hone|ad|od)/u.test(navigator.platform);

const shared = { ArrowUp: "↑", ArrowDown: "↓", Enter: "↵", Escape: "Esc" };
const printed: Record<string, string> = isMac
  ? { ...shared, Mod: "⌘", Shift: "⇧", Alt: "⌥" }
  : { ...shared, Mod: "Ctrl" };

const partsOf = (keys: string) =>
  keys.split("-").map((key) => key.charAt(0).toUpperCase() + key.slice(1));

/** Names a shortcut such as `Mod-Shift-k` the way this computer prints its keys. */
export const keyNames = (keys: string) => partsOf(keys).map((key) => printed[key] ?? key);

export const keyText = (keys: string) => keyNames(keys).join(isMac ? "" : "+");

const spokenMod = isMac ? "Meta" : "Control";

/** The same for `aria-keyshortcuts`, which has names of its own, such as `Meta+Shift+K`. */
export const spokenKeys = (keys: string) =>
  partsOf(keys)
    .map((key) => (key === "Mod" ? spokenMod : key))
    .join("+");
