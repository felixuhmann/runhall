import type { TextSession } from "./commands.ts";

export interface PanelProps<On = TextSession> {
  session: On;
  onClose: () => void;
}
