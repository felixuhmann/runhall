import { endpoints } from "@company/shared";
import type { Issue } from "@company/shared";
import {
  Bell,
  BellRing,
  Bot,
  Box as ProjectIcon,
  Building2,
  Calendar,
  Link2,
  Pencil,
  Plus,
  Send,
  Tag,
  Trash2,
  Undo2,
  UserMinus,
  UserRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useRef, useState } from "react";
import { ThreadLink } from "@/components/author";
import { PendingButton } from "@/components/buttons";
import { ErrorText } from "@/components/feedback";
import { CommentBox } from "@/components/issues/comment-box";
import type { SaveText } from "@/components/issues/comment-box";
import { Box, Comment } from "@/components/issues/comments";
import type { OpenBox } from "@/components/issues/comments";
import { PriorityIcon, StatusIcon } from "@/components/issues/icons";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api";
import { commentsIn } from "@/lib/comments";
import type { CommentDrafts } from "@/lib/comments";
import { describeActivity } from "@/lib/issues";
import type { IssueEvent } from "@/lib/issues";
import { explain, formatAgo, formatInstant } from "@/lib/messages";
import { useIssueSave } from "@/lib/queries";

const icons: Record<Exclude<IssueEvent["kind"], "status" | "priority">, LucideIcon> = {
  created: Plus,
  title: Pencil,
  text: Pencil,
  assignee: UserRound,
  agent: Bot,
  due: Calendar,
  label: Tag,
  project: ProjectIcon,
  customer: Building2,
  assignee_left: UserMinus,
  relation: Link2,
  trashed: Trash2,
  restored: Undo2,
};

function LineIcon({ line }: { line: IssueEvent }) {
  if (line.kind === "status") {
    return <StatusIcon status={line.to} />;
  }
  if (line.kind === "priority") {
    return <PriorityIcon priority={line.to} />;
  }
  const Icon = icons[line.kind];
  return <Icon aria-hidden className="size-4 shrink-0" />;
}

function EventLine({ line }: { line: IssueEvent }) {
  const { workspace } = useShell();
  return (
    <div className="flex gap-3">
      <span className="flex h-5 w-6 shrink-0 items-center justify-center">
        <LineIcon line={line} />
      </span>
      <span className="min-w-0 wrap-anywhere">
        {describeActivity(line, workspace.issuePrefix)}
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
    </div>
  );
}

/** What happened to an issue and what people say about it, and where to say more. */
export function Activity({
  issue,
  drafts,
  saveText,
}: {
  issue: Issue;
  drafts: CommentDrafts;
  saveText: SaveText;
}) {
  const { workspace } = useShell();
  const [open, setOpen] = useState<Array<OpenBox>>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const boxes = {
    number: issue.number,
    drafts,
    saveText,
    open,
    setOpen,
    onDeleted: () => {
      heading.current?.focus();
    },
  };
  const shown = new Set(commentsIn(issue).map(({ id }) => id));
  return (
    <section aria-label="Activity" className="grid content-start gap-4">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <h2 ref={heading} tabIndex={-1} className="font-semibold outline-none">
          Activity
        </h2>
        <Follow issue={issue} />
      </div>
      <ol className="grid gap-4 text-sm text-muted-foreground">
        {issue.activity.map((line, index) =>
          line.kind === "comment" ? (
            <li key={line.id}>
              <Comment comment={line} boxes={boxes}>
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
            </li>
          ) : (
            // oxlint-disable-next-line react/no-array-index-key
            <li key={index}>
              <EventLine line={line} />
            </li>
          ),
        )}
      </ol>
      {open
        .filter(({ comment }) => !shown.has(comment.id))
        .map((box) => (
          // Its author can still copy what they wrote.
          <div key={`${box.kind} ${box.comment.id}`} className="grid gap-2 text-sm">
            <p className="text-muted-foreground">Comment deleted</p>
            <Box {...boxes} box={box} />
          </div>
        ))}
      <CommentBox
        number={issue.number}
        drafts={drafts}
        saveText={saveText}
        name="new"
        label="Comment"
        icon={Send}
        action="Comment"
        send={(id, body) =>
          call(
            endpoints.createComment,
            { workspaceId: workspace.id, number: String(issue.number) },
            { id, parentId: null, body },
          )
        }
      />
    </section>
  );
}

function Follow({ issue: { number, following } }: { issue: Issue }) {
  const { workspace } = useShell();
  const target = { workspaceId: workspace.id, number: String(number) };
  const follow = useIssueSave(workspace.id, number, (next: boolean) =>
    call(endpoints.followIssue, target, { following: next }),
  );
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
      {follow.error ? <ErrorText>{explain(follow.error)}</ErrorText> : null}
      <PendingButton
        variant="ghost"
        size="sm"
        icon={following ? BellRing : Bell}
        pending={follow.isPending}
        title={
          following
            ? "Stop hearing about comments and closing"
            : "Hear about comments and closing in your inbox"
        }
        onClick={() => {
          follow.mutate(!following);
        }}
      >
        {following ? "Following" : "Follow"}
      </PendingButton>
    </div>
  );
}
