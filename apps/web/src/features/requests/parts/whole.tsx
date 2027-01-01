import { ChevronDown } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

/** From here on, a text gets a height of its own, and a button that shows it whole. */
const LONG_TEXT = 1500;

export function Whole({
  label,
  text,
  children,
}: {
  label: string;
  text: string;
  children?: ReactNode;
}) {
  const [isWhole, setIsWhole] = useState(false);
  const shown = children ?? <p className="wrap-anywhere whitespace-pre-wrap">{text}</p>;
  if (text.length <= LONG_TEXT) {
    return shown;
  }
  return (
    <div className="grid gap-2">
      <section
        aria-label={label}
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the keyboard can scroll it too
        tabIndex={0}
        className={
          isWhole
            ? "outline-none"
            : "max-h-80 overflow-y-auto rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        }
      >
        {shown}
      </section>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {text.length.toLocaleString("en")} characters.
        {isWhole ? null : (
          <>
            Scroll to read all of it.
            <Button
              variant="outline"
              size="xs"
              onClick={() => {
                setIsWhole(true);
              }}
            >
              <ChevronDown aria-hidden data-icon="inline-start" />
              Show it whole
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
