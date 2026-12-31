import type { ActivityTarget, Company, CustomerName, Deal, WrittenLine } from "@company/shared";
import { History } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { LeaveGuard } from "@/components/common/leave-guard";
import { Button } from "@/components/ui/button";
import { useSalesComments } from "@/features/comments/api/mutations";
import type { SalesPlace } from "@/features/comments/api/mutations";
import { CommentDrafts } from "@/features/comments/model/comments";
import { ActivityHeading } from "@/features/comments/parts/activity-heading";
import { Comment } from "@/features/comments/parts/comments";
import { DeletedBoxes } from "@/features/comments/parts/deleted-boxes";
import { useCommentBoxes } from "@/features/comments/parts/use-comment-boxes";
import type { Boxes } from "@/features/comments/parts/use-comment-boxes";
import { SeeNews } from "@/features/inbox/parts/see-news";
import { LogBox } from "./log-box.tsx";
import { Logged } from "./logged.tsx";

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
  const [isWhole, setIsWhole] = useState(false);
  const { boxes, heading } = useCommentBoxes({ place, drafts, saveText: undefined });
  const known = new Set(writtenIn(lines));
  return (
    <section aria-label="Activity" className="grid content-start gap-4 border-t pt-6">
      <LeaveGuard draft={drafts.all} />
      <SeeNews target={about} news={news} seen={seen} loadedAt={loadedAt} />
      <ActivityHeading heading={heading} place={place} following={following} news="comments" />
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
      <DeletedBoxes boxes={boxes} known={known} />
      <Lines lines={lines} isWhole={isWhole}>
        {(line) => children(line, { place, boxes, companyId })}
      </Lines>
    </section>
  );
}
