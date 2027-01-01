import type { LucideIcon } from "lucide-react";
import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";
import { rewrite } from "@/features/comments/model/comments";
import { useComment, useSelectedBefore } from "./use-comment.ts";
import type { CommentWriting } from "./use-comment.ts";
import { useMentionMenu } from "./use-mention-menu.tsx";

/** Saves the text of the issue at once and tells whether that worked. Absent while nobody can write. */
export type SaveText = (() => Promise<boolean>) | undefined;

/**
 * Where someone writes a comment, a reply or a change to one. Command or Control with Enter sends it.
 * Its words stay here until they are saved.
 */
export function CommentBox({
  label,
  icon,
  action,
  onCancel,
  isFocused = false,
  placeholder,
  children,
  ...writing
}: CommentWriting & {
  label: string;
  icon: LucideIcon;
  action: string;
  onCancel?: () => void;
  /** Whether it takes the focus when it appears. */
  isFocused?: boolean;
  placeholder?: string;
  /** What else goes with the words, above them. */
  children?: ReactNode;
}) {
  const { draft, write, submit, isPending, refused } = useComment(writing);
  const input = useRef<HTMLTextAreaElement>(null);
  const hasAgents = writing.start === undefined;
  const { inputProps, menu } = useMentionMenu(draft, write, input, hasAgents);
  useEffect(() => {
    if (isFocused) {
      input.current?.focus();
      input.current?.setSelectionRange(input.current.value.length, input.current.value.length);
    }
  }, [isFocused]);
  const selected = useSelectedBefore(input);
  return (
    <form
      noValidate
      className="relative grid gap-2 text-foreground"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {menu}
      {children}
      <InputGroup>
        <InputGroupTextarea
          {...inputProps}
          ref={input}
          aria-label={label}
          placeholder={
            placeholder ??
            `Write a comment, or @ to ${hasAgents ? "ask a teammate or an agent" : "mention a teammate"}`
          }
          value={draft.text}
          readOnly={isPending}
          onChange={(event) => {
            inputProps.onChange(event);
            const { value, selectionStart } = event.target;
            write(rewrite(draft, value, selected.current, selectionStart));
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void submit();
            } else {
              inputProps.onKeyDown(event);
            }
          }}
        />
        <InputGroupAddon align="block-end" className="justify-end">
          {onCancel ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isPending}
              onClick={() => {
                writing.drafts.set(writing.name, null);
                onCancel();
              }}
            >
              <X aria-hidden data-icon="inline-start" />
              Cancel
            </Button>
          ) : null}
          <PendingButton type="submit" size="sm" icon={icon} pending={isPending}>
            {action}
          </PendingButton>
        </InputGroupAddon>
      </InputGroup>
      {refused ? <ErrorText>{refused}</ErrorText> : null}
    </form>
  );
}
