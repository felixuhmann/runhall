import type { TextSession } from "./command.ts";

export interface PanelProps<On = TextSession> {
  session: On;
  onClose: () => void;
}
