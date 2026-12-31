import { Reply, RotateCcw, Save, X } from "lucide-react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText, Loading } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import { toTyped, withAddresses } from "@/features/comments/model/comments";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { CommentBox } from "./comment-box.tsx";
import { isSameBox } from "./use-comment-boxes.ts";
import type { Boxes, OpenBox } from "./use-comment-boxes.ts";
import { useMentionables } from "./use-mentionables.ts";

/** Where someone answers a comment or changes their own. */
export function OpenedBox({
  place,
  drafts,
  saveText,
  setOpen,
  box,
  onClosed,
}: Omit<Boxes, "open" | "onDeleted"> & { box: OpenBox; onClosed?: () => void }) {
  const { workspace } = useShell();
  const { data: all, error, refetch } = useMentionables();
  const { kind, comment } = box;
  const { id, by } = comment;
  const close = () => {
    setOpen((open) => open.filter((it) => !isSameBox(it, box)));
    onClosed?.();
  };
  const shared = { place, drafts, name: `${kind} ${id}`, onSent: close, onCancel: close };
  if (kind === "reply") {
    return (
      <CommentBox
        {...shared}
        saveText={saveText}
        isFocused
        label={`Reply to ${by.name}`}
        icon={Reply}
        action="Reply"
        send={(replyId, words) => place.add({ id: replyId, parentId: id, body: words })}
      />
    );
  }
  // Two with one name are written differently, which only the list can tell.
  if (!all) {
    return <NoNames error={error} onRetry={() => void refetch()} onCancel={close} />;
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
      send={(_, words) => place.edit(id, words)}
    />
  );
}

/** Stands for the box until the names have loaded. */
const NoNames = ({
  error,
  onRetry,
  onCancel,
}: {
  error: Error | null;
  onRetry: () => void;
  onCancel: () => void;
}) => (
  <div className="grid gap-2">
    {error ? <ErrorText>{explain(error)}</ErrorText> : <Loading />}
    <div className="flex justify-end gap-2">
      <Button variant="ghost" size="sm" onClick={onCancel}>
        <X aria-hidden data-icon="inline-start" />
        Cancel
      </Button>
      {error ? (
        <PendingButton size="sm" icon={RotateCcw} pending={false} onClick={onRetry}>
          Try again
        </PendingButton>
      ) : null}
    </div>
  </div>
);
