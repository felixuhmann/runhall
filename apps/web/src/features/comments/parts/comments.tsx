import type { IssueComment } from "@company/shared";
import { Reply, Trash2 } from "lucide-react";
import { useRef } from "react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Markdown } from "@/features/editor/parts/markdown";
import { AuthorFace, ThreadLink } from "@/features/people/parts/author";
import { useShell } from "@/hooks/use-shell";
import { formatAgo, formatInstant } from "@/lib/format/time";
import { OpenedBox } from "./opened-box.tsx";
import { OwnMenu } from "./own-menu.tsx";
import { isSameBox } from "./use-comment-boxes.ts";
import type { Boxes, OpenBox } from "./use-comment-boxes.ts";

export function Comment({
  comment,
  boxes,
  where,
  children,
}: {
  comment: IssueComment;
  /** Null where it can only be read. */
  boxes: Boxes | null;
  /** Leads to what it is about, if that is not on the screen. */
  where?: ReactNode;
  /** Its replies. Absent for a reply, which has none. */
  children?: ReactNode;
}) {
  const { me, workspace } = useShell();
  const article = useRef<HTMLElement>(null);
  const { by, body, mentions } = comment;
  const isDeleted = body === null;
  const boxOf = (kind: OpenBox["kind"]) =>
    boxes?.open.find((box) => box.kind === kind && box.comment.id === comment.id);
  const begin = (kind: OpenBox["kind"]) => {
    boxes?.setOpen((others) => [
      ...others.filter((box) => !isSameBox(box, { kind, comment })),
      { kind, comment },
    ]);
  };
  const [editing, replying] = [boxOf("edit"), boxOf("reply")];
  const draw = (box: OpenBox) =>
    boxes && (
      <OpenedBox
        {...boxes}
        box={box}
        onClosed={() => {
          article.current?.focus();
        }}
      />
    );
  const canReply = boxes !== null && children !== undefined && !isDeleted;
  return (
    <article
      ref={article}
      tabIndex={-1}
      aria-label={isDeleted ? "Deleted comment" : `Comment by ${by.name}`}
      className="flex gap-3 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span className="flex h-7 w-6 shrink-0 items-center justify-center">
        {isDeleted ? <Trash2 aria-hidden className="size-4" /> : <AuthorFace by={by} />}
      </span>
      <div className="grid min-w-0 flex-1 gap-1">
        {isDeleted ? (
          <p className="leading-7">Comment deleted</p>
        ) : (
          <div className="flex min-h-7 items-center gap-2">
            <Origin comment={comment} where={where} />
            {boxes && comment.authorId === me.user.id && !editing ? (
              <OwnMenu
                what="comment"
                note="Replies to it stay."
                scope={boxes.place.scope}
                remove={() => boxes.place.remove(comment.id)}
                onDeleted={boxes.onDeleted}
                onEdit={() => {
                  begin("edit");
                }}
              />
            ) : null}
          </div>
        )}
        {editing ? draw(editing) : null}
        {editing || isDeleted ? null : (
          <div className="text-foreground [&_p]:whitespace-pre-line">
            <Markdown workspaceId={workspace.id} text={body} people={mentions} />
          </div>
        )}
        {children}
        {replying ? draw(replying) : null}
        {canReply && !replying ? (
          <Button
            variant="ghost"
            size="sm"
            className="justify-self-start"
            onClick={() => {
              begin("reply");
            }}
          >
            <Reply aria-hidden data-icon="inline-start" />
            Reply
          </Button>
        ) : null}
      </div>
    </article>
  );
}

/** Who wrote it, when, and the thread in which an agent did. */
const Origin = ({
  comment: { by, at, editedAt, thread },
  where,
}: {
  comment: IssueComment;
  where: ReactNode;
}) => (
  <p className="min-w-0 wrap-anywhere">
    <span className="font-medium text-foreground">{by.name}</span>{" "}
    <time dateTime={at} title={formatInstant(at)}>
      {formatAgo(at)}
    </time>
    {editedAt ? <span title={formatInstant(editedAt)}> · Edited</span> : null}
    {thread ? (
      <>
        {" · "}
        <ThreadLink thread={thread} />
      </>
    ) : null}
    {where ? <> · {where}</> : null}
  </p>
);
