import { cn } from "cn";
import { Check, RotateCcw, Sparkles, X } from "lucide-react";
import type { KeyboardEvent, Ref } from "react";
import { Button } from "@/components/ui/button";
import { lineDiff } from "@/lib/line-diff";

const signs = { same: "", added: "+", removed: "−" };

/** What AI would write in the place of some words. */
export const Proposal = ({
  before,
  after,
  acceptButton,
  onKeyDown,
  onRetry,
  onDiscard,
  onAccept,
}: {
  before: string;
  after: string;
  acceptButton: Ref<HTMLButtonElement>;
  onKeyDown: (event: KeyboardEvent) => void;
  onRetry: () => void;
  onDiscard: () => void;
  onAccept: () => void;
}) => (
  <div
    role="group"
    aria-label="AI proposal"
    className="flex w-[min(26rem,calc(100vw-2rem))] flex-col gap-2 p-1"
    onKeyDown={onKeyDown}
  >
    <div className="flex items-center justify-between gap-2">
      <AiHeading>AI proposal</AiHeading>
      <Button variant="link" size="sm" className="h-7 text-muted-foreground" onClick={onRetry}>
        <RotateCcw aria-hidden data-icon="inline-start" />
        Try again
      </Button>
    </div>
    <div className="max-h-60 overflow-y-auto rounded-md border p-2 text-xs leading-relaxed">
      {lineDiff(before, after).map(({ kind, text }, index) => (
        <div
          // Lines can repeat, and the list never changes.
          key={index}
          className={cn(
            "flex gap-2 px-1 py-0.5 wrap-anywhere whitespace-pre-wrap",
            kind === "added" && "bg-suggested/10 text-suggested-foreground",
            kind === "removed" && "bg-destructive/10 text-destructive",
          )}
        >
          <span aria-hidden className="w-3 shrink-0 text-center font-mono opacity-60">
            {signs[kind]}
          </span>
          <LineText kind={kind}>{text || "\u00A0"}</LineText>
        </div>
      ))}
    </div>
    <div className="flex items-center justify-between gap-2">
      <Button variant="ghost" size="sm" onClick={onDiscard}>
        <X data-icon="inline-start" aria-hidden />
        Discard
      </Button>
      <Button ref={acceptButton} size="sm" onClick={onAccept}>
        <Check data-icon="inline-start" aria-hidden />
        Accept
      </Button>
    </div>
  </div>
);

export const AiHeading = ({ children }: { children: string }) => (
  <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
    <Sparkles aria-hidden className="size-3.5" />
    {children}
  </span>
);

/** Says to a screen reader what the colors show. */
function LineText({ kind, children }: { kind: keyof typeof signs; children: string }) {
  switch (kind) {
    case "added":
      return <ins className="flex-1 no-underline">{children}</ins>;
    case "removed":
      return <del className="flex-1">{children}</del>;
    case "same":
      return <span className="flex-1">{children}</span>;
  }
}
