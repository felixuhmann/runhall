import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * What this person wrote and never sent stays until they put it away, and they learn when their own
 * decision did not count. `by` is who decided, null for themselves and undefined for nobody.
 */
export function Unsent({
  isQuestion,
  isLate,
  by,
  text,
  onDismiss,
}: {
  isQuestion: boolean;
  isLate: boolean;
  by: string | null | undefined;
  text: string;
  onDismiss: () => void;
}) {
  if (by === null || (!isLate && !text)) {
    return null;
  }
  return (
    <div role="alert" className="grid justify-items-start gap-2 rounded-lg bg-muted px-3 py-2">
      <p>
        {!by
          ? `This was closed before you decided.${text ? " This was not sent:" : ""}`
          : isLate
            ? `${by} was faster, so your decision did not count.`
            : `${by} ${isQuestion ? "answered" : "decided"} first. This was not sent:`}
      </p>
      {text ? (
        <p className="wrap-anywhere whitespace-pre-wrap text-muted-foreground">{text}</p>
      ) : null}
      <Button variant="outline" size="sm" onClick={onDismiss}>
        <Check aria-hidden data-icon="inline-start" />
        Got it
      </Button>
    </div>
  );
}
