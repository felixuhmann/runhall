import { endpoints } from "@company/shared";
import type { IssueComment } from "@company/shared";
import { Pencil, Reply, RotateCcw, Save, Trash2, X } from "lucide-react";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { PendingButton } from "@/components/buttons";
import { Confirm } from "@/components/confirm";
import { CommentBox } from "@/components/issues/comment-box";
import type { SaveText } from "@/components/issues/comment-box";
import { ErrorText, Loading } from "@/components/feedback";
import { Markdown } from "@/components/markdown";
import { AuthorFace, ThreadLink } from "@/components/author";
import { RowMenu } from "@/components/row-menu";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useMentionables } from "@/hooks/use-mentionables";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api";
import { toTyped, withAddresses } from "@/lib/comments";
import type { CommentDrafts } from "@/lib/comments";
import { explain, formatAgo, formatInstant } from "@/lib/messages";
import { useIssueSave } from "@/lib/queries";

/** A box that someone opened below a comment or in its place. */
export interface OpenBox {
  kind: "reply" | "edit";
  /** As it was when they opened the box. */
  comment: IssueComment;
}

/** What each comment needs to know about the boxes. */
export interface Boxes {
  number: number;
  drafts: CommentDrafts;
  saveText: SaveText;
  open: Array<OpenBox>;
  setOpen: (change: (open: Array<OpenBox>) => Array<OpenBox>) => void;
  /** Takes the focus of a comment that is gone. */
  onDeleted: () => void;
}

const isSame = (one: OpenBox, other: OpenBox) =>
  one.kind === other.kind && one.comment.id === other.comment.id;

export function Box({
  number,
  drafts,
  saveText,
  setOpen,
  box,
  onClosed,
}: Omit<Boxes, "open" | "onDeleted"> & { box: OpenBox; onClosed?: () => void }) {
  const { workspace } = useShell();
  const { data: all, error, refetch } = useMentionables();
  const target = { workspaceId: workspace.id, number: String(number) };
  const { kind, comment } = box;
  const { id, by } = comment;
  const close = () => {
    setOpen((open) => open.filter((it) => !isSame(it, box)));
    onClosed?.();
  };
  const shared = { number, drafts, name: `${kind} ${id}`, onSent: close, onCancel: close };
  if (kind === "reply") {
    return (
      <CommentBox
        {...shared}
        saveText={saveText}
        isFocused
        label={`Reply to ${by.name}`}
        icon={Reply}
        action="Reply"
        send={(replyId, words) =>
          call(endpoints.createComment, target, { id: replyId, parentId: id, body: words })
        }
      />
    );
  }
  // Two with one name are written differently, which only the list can tell.
  if (!all) {
    return (
      <div className="grid gap-2">
        {error ? <ErrorText>{explain(error)}</ErrorText> : <Loading />}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={close}>
            <X aria-hidden data-icon="inline-start" />
            Cancel
          </Button>
          {error ? (
            <PendingButton
              size="sm"
              icon={RotateCcw}
              pending={false}
              onClick={() => void refetch()}
            >
              Try again
            </PendingButton>
          ) : null}
        </div>
      </div>
    );
  }
  const body = withAddresses(comment.body ?? "", workspace.id, location);
  return (
    <CommentBox
      {...shared}
      isFocused
      start={{ id, ...toTyped({ ...comment, body }, all) }}
      label="Your comment"
      icon={Save}
      action="Save"
      send={(_, words) =>
        call(endpoints.editComment, { ...target, commentId: id }, { body: words })
      }
    />
  );
}

export function Comment({
  comment,
  boxes,
  children,
}: {
  comment: IssueComment;
  boxes: Boxes;
  /** Its replies. Absent for a reply, which has none. */
  children?: ReactNode;
}) {
  const { me, workspace } = useShell();
  const article = useRef<HTMLElement>(null);
  const { by, at, body, editedAt, mentions, thread } = comment;
  const { open, setOpen } = boxes;
  const boxOf = (kind: OpenBox["kind"]) =>
    open.find((box) => box.kind === kind && box.comment.id === comment.id);
  const begin = (kind: OpenBox["kind"]) => {
    setOpen((others) => [
      ...others.filter((box) => !isSame(box, { kind, comment })),
      { kind, comment },
    ]);
  };
  const [editing, replying] = [boxOf("edit"), boxOf("reply")];
  const box = (opened: OpenBox) => (
    <Box
      {...boxes}
      box={opened}
      onClosed={() => {
        article.current?.focus();
      }}
    />
  );
  return (
    <article
      ref={article}
      tabIndex={-1}
      aria-label={body === null ? "Deleted comment" : `Comment by ${by.name}`}
      className="flex gap-3 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span className="flex h-7 w-6 shrink-0 items-center justify-center">
        {body === null ? <Trash2 aria-hidden className="size-4" /> : <AuthorFace by={by} />}
      </span>
      <div className="grid min-w-0 flex-1 gap-1">
        {body === null ? (
          <p className="leading-7">Comment deleted</p>
        ) : (
          <div className="flex min-h-7 items-center gap-2">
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
            </p>
            {comment.authorId === me.user.id && !editing ? (
              <OwnMenu
                number={boxes.number}
                comment={comment}
                onDeleted={boxes.onDeleted}
                onEdit={() => {
                  begin("edit");
                }}
              />
            ) : null}
          </div>
        )}
        {editing ? (
          box(editing)
        ) : body === null ? null : (
          <div className="text-foreground [&_p]:whitespace-pre-line">
            <Markdown workspaceId={workspace.id} text={body} people={mentions} />
          </div>
        )}
        {children}
        {replying ? (
          box(replying)
        ) : children === undefined || body === null ? null : (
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
        )}
      </div>
    </article>
  );
}

function OwnMenu({
  number,
  comment: { id },
  onDeleted,
  onEdit,
}: {
  number: number;
  comment: IssueComment;
  onDeleted: () => void;
  onEdit: () => void;
}) {
  const { workspace } = useShell();
  const [isDeleting, setIsDeleting] = useState(false);
  const isEditing = useRef(false);
  const target = { workspaceId: workspace.id, number: String(number), commentId: id };
  const remove = useIssueSave<void>(workspace.id, number, () =>
    call(endpoints.deleteComment, target, null),
  );
  return (
    <>
      {/* The box takes the focus, so the menu must not give it back. */}
      <RowMenu name="your comment" finalFocus={() => !isEditing.current}>
        <DropdownMenuItem
          onClick={() => {
            isEditing.current = true;
            onEdit();
          }}
        >
          <Pencil />
          Edit
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          onClick={() => {
            setIsDeleting(true);
          }}
        >
          <Trash2 />
          Delete
        </DropdownMenuItem>
      </RowMenu>
      <Confirm
        isOpen={isDeleting}
        onOpenChange={setIsDeleting}
        icon={Trash2}
        title="Delete this comment?"
        body="Its words are gone for good. Replies to it stay."
        action="Delete comment"
        mutation={remove}
        onDone={onDeleted}
      />
    </>
  );
}
