import type { ActivityTarget, Company, CustomerName, Deal, WrittenLine } from "@company/shared";
import { History } from "lucide-react";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { LeaveGuard } from "@/components/common/leave-guard";
import { Button } from "@/components/ui/button";
import { CommentDrafts } from "@/features/comments/model/comments";
import { Box, Comment } from "@/features/comments/parts/comments";
import type { Boxes, OpenBox } from "@/features/comments/parts/comments";
import { Follow } from "@/features/comments/parts/follow";
import { useSalesComments } from "@/features/comments/parts/use-comment-place";
import type { SalesPlace } from "@/features/comments/parts/use-comment-place";
import { SeeNews } from "@/features/inbox/parts/see-news";
import { LogBox, Logged } from "@/features/sales-activity/components/logged";

/** What someone needs to answer, change and delete what is written here. */
export interface Writing {
  place: SalesPlace;
  boxes: Boxes;
  companyId: string;
}

const FEW = 10;

/** The newest first, although they come the other way round. It starts with a few of them. */
export function Lines<Line extends { kind: string } | { id: string }>({
  lines,
  isWhole = false,
  children,
}: {
  lines: Array<Line>;
  isWhole?: boolean;
  children: (line: Line) => ReactNode;
}) {
  // What comes later adds to these, so that nothing goes away while someone writes in it.
  const [hidden, setHidden] = useState(() => Math.max(0, lines.length - FEW));
  const shown = isWhole ? lines : lines.slice(hidden);
  return (
    <>
      <ol className="grid gap-4 text-sm text-muted-foreground">
        {shown
          .map((line, index) => (
            <li key={"id" in line ? line.id : lines.length - shown.length + index}>
              {children(line)}
            </li>
          ))
          .toReversed()}
      </ol>
      {shown.length < lines.length ? (
        <div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setHidden(0);
            }}
          >
            <History aria-hidden data-icon="inline-start" />
            Show all {lines.length}
          </Button>
        </div>
      ) : null}
    </>
  );
}

/** A comment with its replies, or a call, meeting or email. Only to read without `writing`. */
export function Written({
  line,
  where,
  writing,
}: {
  line: WrittenLine;
  where?: ReactNode;
  writing: Writing | null;
}) {
  if (line.kind === "logged") {
    return <Logged line={line} where={where} writing={writing} />;
  }
  const boxes = writing?.boxes ?? null;
  return (
    <Comment comment={line} where={where} boxes={boxes}>
      {line.replies.length > 0 ? (
        <ol className="grid gap-4 py-2">
          {line.replies.map((reply) => (
            <li key={reply.id}>
              <Comment comment={reply} boxes={boxes} />
            </li>
          ))}
        </ol>
      ) : null}
    </Comment>
  );
}

const writtenIn = (lines: Array<{ kind: string } | WrittenLine>) =>
  lines.flatMap((line) =>
    "replies" in line ? [line.id, ...line.replies.map(({ id }) => id)] : [],
  );

/** What happened to a company or a deal and what people say about it, and where to say more. */
export function WrittenActivity<Line extends { kind: string } | WrittenLine>({
  about,
  companyId,
  contacts,
  followed: { following, news, seen },
  loadedAt,
  lines,
  children,
}: {
  about: ActivityTarget;
  /** Whose contacts come first. */
  companyId: string;
  /** Who took part in a call, meeting or email unless someone says otherwise. */
  contacts: Array<CustomerName>;
  followed: Pick<Company | Deal, "following" | "news" | "seen">;
  loadedAt: number;
  lines: Array<Line>;
  children: (line: Line, writing: Writing) => ReactNode;
}) {
  const place = useSalesComments(about);
  const [drafts] = useState(() => new CommentDrafts(() => undefined));
  const [open, setOpen] = useState<Array<OpenBox>>([]);
  const [isWhole, setIsWhole] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const boxes = {
    place,
    drafts,
    saveText: undefined,
    open,
    setOpen,
    onDeleted: () => {
      heading.current?.focus();
    },
  };
  const known = new Set(writtenIn(lines));
  return (
    <section aria-label="Activity" className="grid content-start gap-4 border-t pt-6">
      <LeaveGuard draft={drafts.all} />
      <SeeNews target={about} news={news} seen={seen} loadedAt={loadedAt} />
      <div className="flex min-h-7 items-center justify-between gap-2">
        <h2 ref={heading} tabIndex={-1} className="font-semibold outline-none">
          Activity
        </h2>
        <Follow place={place} following={following} news="comments" />
      </div>
      <LogBox
        place={place}
        drafts={drafts}
        companyId={companyId}
        contacts={contacts}
        onLogged={() => {
          // It stands at its day, which can be far back.
          setIsWhole(true);
        }}
      />
      {open
        .filter(({ comment }) => !known.has(comment.id))
        .map((box) => (
          // Its author can still copy what they wrote.
          <div key={`${box.kind} ${box.comment.id}`} className="grid gap-2 text-sm">
            <p className="text-muted-foreground">Comment deleted</p>
            <Box {...boxes} box={box} />
          </div>
        ))}
      <Lines lines={lines} isWhole={isWhole}>
        {(line) => children(line, { place, boxes, companyId })}
      </Lines>
    </section>
  );
}
