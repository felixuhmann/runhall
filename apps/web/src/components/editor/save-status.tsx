import { Check, CircleAlert, CircleDashed } from "lucide-react";
import { useEffect, useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import type { SaveState } from "@/lib/autosave";

const ago = new Intl.RelativeTimeFormat("en", { style: "narrow" });

function since(at: number): string {
  const minutes = Math.floor((Date.now() - at) / 60_000);
  if (minutes < 1) {
    return "just now";
  }
  return minutes < 60
    ? ago.format(-minutes, "minute")
    : ago.format(-Math.floor(minutes / 60), "hour");
}

const looks = {
  saved: { label: "Saved", icon: <Check aria-hidden className="size-3.5" /> },
  unsaved: { label: "Unsaved changes", icon: <CircleDashed aria-hidden className="size-3.5" /> },
  saving: { label: "Saving…", icon: <Spinner aria-hidden className="size-3.5" /> },
  conflict: { label: "Not saved", icon: <CircleAlert aria-hidden className="size-3.5" /> },
  refused: { label: "Not saved", icon: <CircleAlert aria-hidden className="size-3.5" /> },
  failed: { label: "Save failed", icon: <CircleAlert aria-hidden className="size-3.5" /> },
};

/** Quiet, because every pause in writing changes it. Whatever goes wrong shows as an alert too. */
export function SaveStatus({ state }: { state: SaveState }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => {
      setTick((tick) => tick + 1);
    }, 30_000);
    return () => {
      clearInterval(timer);
    };
  }, []);
  const { label, icon } = looks[state.kind];
  return (
    <span className="flex items-center gap-1.5 px-1 text-xs text-muted-foreground" title={label}>
      {icon}
      <span className="max-sm:sr-only">{label}</span>
      {state.kind === "saved" && state.at !== null ? (
        <span className="-ml-0.5 tabular-nums max-lg:sr-only">{since(state.at)}</span>
      ) : null}
    </span>
  );
}
