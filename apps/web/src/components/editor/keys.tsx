import { Kbd, KbdGroup } from "@/components/ui/kbd";

const isMac = /Mac|iP(?:hone|ad|od)/u.test(navigator.platform);

const arrows = { ArrowUp: "↑", ArrowDown: "↓", Enter: "↵" };
const names: Record<string, string> = isMac
  ? { ...arrows, Mod: "⌘", Shift: "⇧", Alt: "⌥" }
  : { ...arrows, Mod: "Ctrl" };

/** Names a shortcut such as `Mod-Shift-k` the way this computer prints its keys. */
export const keyNames = (keys: string) =>
  keys.split("-").map((key) => names[key] ?? key.charAt(0).toUpperCase() + key.slice(1));

export const keyText = (keys: string) => keyNames(keys).join(isMac ? "" : "+");

export function Keys({ keys }: { keys: string }) {
  return (
    <KbdGroup>
      {keyNames(keys).map((key) => (
        <Kbd key={key}>{key}</Kbd>
      ))}
    </KbdGroup>
  );
}
