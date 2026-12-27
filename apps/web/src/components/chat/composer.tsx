import { AuiIf, ComposerPrimitive } from "@assistant-ui/react";
import { ArrowUp, Square } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

/**
 * Enter sends and Shift + Enter starts a line. During the work, Stop stands next to Send. `model`
 * stands on the other side.
 */
export function Composer({
  label,
  placeholder,
  model,
  audience,
  isWorking,
}: {
  label: string;
  placeholder: string;
  model?: ReactNode;
  /** Who sees the thread, where that is a choice. */
  audience?: ReactNode;
  isWorking: boolean;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    // On a touch screen this would open the keyboard over the conversation.
    if (matchMedia("(pointer: fine)").matches) {
      input.current?.focus({ preventScroll: true });
    }
  }, []);
  return (
    <ComposerPrimitive.Root className="flex cursor-text flex-col rounded-[26px] border bg-background shadow-[0_2px_14px_rgb(0_0_0/0.06)] transition-colors focus-within:border-foreground/25">
      <ComposerPrimitive.Input
        ref={input}
        aria-label={label}
        placeholder={placeholder}
        rows={1}
        maxRows={8}
        cancelOnEscape={false}
        className="min-h-[52px] w-full resize-none bg-transparent px-5 pt-3.5 pb-1 text-base leading-6 outline-none placeholder:text-muted-foreground md:text-[15px]"
      />
      <div className="flex items-center gap-1.5 px-2 pt-1 pb-2">
        <div className="mr-auto flex min-w-0 items-center gap-0.5">
          {model}
          {audience}
        </div>
        {isWorking ? (
          <ComposerPrimitive.Cancel asChild>
            <Button variant="secondary" size="icon-lg" aria-label="Stop" className="rounded-full">
              <Square aria-hidden className="size-3 fill-current" />
            </Button>
          </ComposerPrimitive.Cancel>
        ) : null}
        <AuiIf condition={({ composer }) => !isWorking || !composer.isEmpty}>
          <ComposerPrimitive.Send asChild>
            <Button
              size="icon-lg"
              aria-label="Send"
              className="rounded-full disabled:bg-muted-foreground/40 disabled:opacity-100"
            >
              <ArrowUp aria-hidden />
            </Button>
          </ComposerPrimitive.Send>
        </AuiIf>
      </div>
    </ComposerPrimitive.Root>
  );
}
