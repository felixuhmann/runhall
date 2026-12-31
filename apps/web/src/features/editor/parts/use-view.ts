import { useState } from "react";
import { z } from "zod";

const settings = z.object({
  isToolbarOpen: z.boolean(),
  isCompleting: z.boolean(),
});

export type View = z.output<typeof settings>;

const KEY = "runhall-editor";
const usual: View = {
  isToolbarOpen: true,
  isCompleting: true,
};

function stored(): View {
  try {
    return settings.parse(JSON.parse(localStorage.getItem(KEY) ?? ""));
  } catch {
    return usual;
  }
}

/** How this person likes to write, kept in this browser. */
export function useView() {
  const [view, setView] = useState(stored);
  const change = (next: Partial<View>) => {
    const changed = { ...view, ...next };
    localStorage.setItem(KEY, JSON.stringify(changed));
    setView(changed);
  };
  return { view, change };
}
