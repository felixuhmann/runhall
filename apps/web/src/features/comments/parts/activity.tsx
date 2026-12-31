import { History } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ThreadLink } from "@/features/people/parts/author";
import { formatAgo, formatInstant } from "@/lib/format/time";

const FEW = 5;
interface Changed {
  at: string;
  thread: ComponentProps<typeof ThreadLink>["thread"] | null;
}

export const LineIcon = ({ icon: Icon }: { icon: LucideIcon }) => (
  <Icon aria-hidden className="size-4 shrink-0" />
);

/** A change in a few words, with when it was and where an agent made it. */
export const ChangeLine = ({
  line: { at, thread },
  icon,
  where,
  children,
}: {
  line: Changed;
  icon: ReactNode;
  /** Leads to what it is about, if that is not on the screen. */
  where?: ReactNode;
  children: string;
}) => (
  <div className="flex gap-3">
    <span className="flex h-5 w-6 shrink-0 items-center justify-center">{icon}</span>
    <span className="min-w-0 wrap-anywhere">
      {children}
      {" · "}
      <time dateTime={at} title={formatInstant(at)}>
        {formatAgo(at)}
      </time>
      {thread ? (
        <>
          {" · "}
          <ThreadLink thread={thread} />
        </>
      ) : null}
      {where ? <> · {where}</> : null}
    </span>
  </div>
);

/** What happened to a thing itself, the newest at the end. It starts with the last lines only. */
export function Activity<Line extends Changed>({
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
          <li key={lines.length - shown.length + index}>
            <ChangeLine line={line} icon={icon(line)}>
              {describe(line)}
            </ChangeLine>
          </li>
        ))}
      </ol>
    </section>
  );
}
