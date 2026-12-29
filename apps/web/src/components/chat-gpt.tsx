import { Gauge } from "lucide-react";
import { Button } from "@/components/ui/button";

const USAGE = "https://chatgpt.com/settings/usage";

/** Where people see and limit what their ChatGPT plan spends in Runhall. */
export function ManageUsage() {
  return (
    <Button
      size="sm"
      variant="outline"
      nativeButton={false}
      render={<a href={USAGE} target="_blank" rel="noreferrer" />}
    >
      <Gauge aria-hidden data-icon="inline-start" />
      Manage usage
    </Button>
  );
}

/** Stands by the picker while a thread uses Codex. */
export function ChatGptPlan() {
  return (
    <p className="px-4 pb-2.5 text-xs text-muted-foreground">
      Using ChatGPT plan ·{" "}
      <a
        href={USAGE}
        target="_blank"
        rel="noreferrer"
        className="underline underline-offset-4 hover:text-foreground"
      >
        Manage usage
      </a>
    </p>
  );
}
