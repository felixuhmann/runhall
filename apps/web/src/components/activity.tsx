import { History } from "lucide-react";
import { useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { ThreadLink } from "@/components/author";
import { Button } from "@/components/ui/button";
import { formatAgo, formatInstant } from "@/lib/messages";

const FEW = 5;

/** What happened to a thing itself, the newest at the end. It starts with the last lines only. */
export function Activity<
  Line extends { at: string; thread: ComponentProps<typeof ThreadLink>["thread"] | null },
>({
  lines,
  icon,
  describe,
}: {
  lines: Array<Line>;
  icon: (line: Line) => ReactNode;
  describe: (line: Line) => string;
}) {
  const [isWhole, setIsWhole] = useState(false);
  const shown = isWhole ? lines : lines.slice(-FEW);
  return (
    <section aria-label="Activity" className="grid content-start gap-4 border-t pt-6">
      <h2 className="font-semibold">Activity</h2>
      {shown.length < lines.length ? (
        <div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setIsWhole(true);
            }}
          >
            <History aria-hidden data-icon="inline-start" />
            Show all {lines.length}
          </Button>
        </div>
      ) : null}
      <ol className="grid gap-4 text-sm text-muted-foreground">
        {shown.map((line, index) => (
          // oxlint-disable-next-line react/no-array-index-key
          <li key={lines.length - shown.length + index} className="flex gap-3">
            <span className="flex h-5 w-6 shrink-0 items-center justify-center">{icon(line)}</span>
            <span className="min-w-0 wrap-anywhere">
              {describe(line)}
              {" · "}
              <time dateTime={line.at} title={formatInstant(line.at)}>
                {formatAgo(line.at)}
              </time>
              {line.thread ? (
                <>
                  {" · "}
                  <ThreadLink thread={line.thread} />
                </>
              ) : null}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
