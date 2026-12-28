import { createCommentInput } from "@company/shared";
import type { Issue } from "@company/shared";
import type { LucideIcon } from "lucide-react";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { PendingButton } from "@/components/buttons";
import { useTypedMenu } from "@/components/chat/typed-menu";
import { ErrorText } from "@/components/feedback";
import { AgentFace, PersonAvatar } from "@/components/names";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";
import { useMentionables } from "@/hooks/use-mentionables";
import { useShell } from "@/hooks/use-shell";
import { codeOf } from "@/lib/api";
import {
  mentionAt,
  newDraft,
  offered,
  rewrite,
  toStored,
  withLinks,
  wordsFor,
} from "@/lib/comments";
import type { CommentDraft, CommentDrafts } from "@/lib/comments";
import { NO_MODEL } from "@/lib/issues";
import { explain } from "@/lib/messages";
import { useIssueSave } from "@/lib/queries";

function explainComment(error: unknown) {
  switch (codeOf(error)) {
    case "not_found":
      return "The issue is in Trash or the comment was deleted, so this was not saved. You can still copy your words.";
    case "invalid":
      return "Someone you mention is no longer here, or is an agent you can’t use, so this was not saved. Take out the name and try again.";
    case "model_removed":
      return NO_MODEL;
    default:
      return explain(error);
  }
}

/** Saves the text of the issue at once and tells whether that worked. Absent while nobody can write. */
export type SaveText = (() => Promise<boolean>) | undefined;

/**
 * Where someone writes a comment, a reply or a change to one. Command or Control with Enter sends it.
 * Its words stay here until they are saved.
 */
export function CommentBox({
  number,
  drafts,
  name,
  start,
  label,
  icon,
  action,
  send,
  saveText,
  onSent,
  onCancel,
  isFocused = false,
}: {
  /** Of the issue. */
  number: number;
  drafts: CommentDrafts;
  /** Of this box among the `drafts`. */
  name: string;
  /** What it begins with. Later changes to it do nothing. */
  start?: CommentDraft;
  label: string;
  icon: LucideIcon;
  action: string;
  send: (id: string, body: string) => Promise<Issue>;
  /**
   * Comes before a comment that names an agent, because the agent reads the issue at once. Left out
   * for a change to a comment, which no agent hears about and which offers none.
   */
  saveText?: SaveText;
  onSent?: () => void;
  onCancel?: () => void;
  /** Whether it takes the focus when it appears. */
  isFocused?: boolean;
}) {
  const { workspace } = useShell();
  const [first] = useState(() => start ?? newDraft());
  const [draft, setDraft] = useState(() => drafts.get(name) ?? first);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const write = (next: CommentDraft) => {
    setDraft(next);
    setProblem(null);
    drafts.set(name, next.text.trim() && next.text !== first.text ? next : null);
  };
  const isChange = start !== undefined;
  const { inputProps, menu } = useMentionMenu(draft, write, input, !isChange);
  const save = useIssueSave(workspace.id, number, ({ id, body }: { id: string; body: string }) =>
    send(id, body),
  );
  useEffect(() => {
    if (isFocused) {
      input.current?.focus();
      input.current?.setSelectionRange(input.current.value.length, input.current.value.length);
    }
  }, [isFocused]);
  /** What was selected before the last change, which the change itself does not say. */
  const selected = useRef({ start: 0, end: 0 });
  useEffect(() => {
    const box = input.current;
    const remember = () => {
      if (box) {
        selected.current = { start: box.selectionStart, end: box.selectionEnd };
      }
    };
    // `onBeforeInput` of React does not come when something is deleted.
    box?.addEventListener("beforeinput", remember);
    return () => box?.removeEventListener("beforeinput", remember);
  }, []);
  const [isSavingText, setIsSavingText] = useState(false);
  const isPending = isSavingText || save.isPending;
  const submit = async () => {
    if (isPending) {
      return;
    }
    const body = createCommentInput.shape.body.safeParse(withLinks(toStored(draft), location));
    if (!body.success) {
      setProblem(body.error.issues[0]?.message ?? null);
      return;
    }
    setProblem(null);
    if (!isChange && saveText && draft.mentions.some(({ kind }) => kind === "agent")) {
      setIsSavingText(true);
      const isSaved = await saveText();
      setIsSavingText(false);
      if (!isSaved) {
        setProblem(
          "The text of the issue is not saved, and the agent would not see it. Save that first.",
        );
        return;
      }
    }
    save.mutate(
      { id: draft.id, body: body.data },
      {
        onSuccess: () => {
          write(newDraft());
          onSent?.();
        },
      },
    );
  };
  const refused = problem ?? (save.error ? explainComment(save.error) : null);
  return (
    <form
      className="relative grid gap-2 text-foreground"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {menu}
      <InputGroup>
        <InputGroupTextarea
          {...inputProps}
          ref={input}
          aria-label={label}
          placeholder={
            isChange
              ? "Write a comment, or @ to mention a teammate"
              : "Write a comment, or @ to ask a teammate or an agent"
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
                drafts.set(name, null);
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

/** Offers teammates, and agents if they would hear about it, while someone types `@` and a name. */
function useMentionMenu(
  draft: CommentDraft,
  write: (draft: CommentDraft) => void,
  input: RefObject<HTMLTextAreaElement | null>,
  hasAgents: boolean,
) {
  const { me } = useShell();
  const { data: all = [], error } = useMentionables();
  const others = all.filter(
    ({ kind, id }) => id !== me.user.id && (hasAgents || kind === "person"),
  );
  return useTypedMenu({
    input,
    text: draft.text,
    typedAt: mentionAt,
    label: hasAgents ? "Teammates and agents" : "Teammates",
    isPending: all.length === 0 && !error,
    find: (letters) => {
      const found = offered(letters, others);
      if (found?.length === 0) {
        return error ? explain(error) : `No matching teammate${hasAgents ? " or agent" : ""}.`;
      }
      return found ?? [];
    },
    wordsFor: (one) => wordsFor(one, all),
    draw: (one) => (
      <span className="flex min-w-0 items-center gap-3">
        <span className="flex w-6 shrink-0 justify-center">
          {one.kind === "agent" ? <AgentFace face={one.face} /> : <PersonAvatar name={one.name} />}
        </span>
        <span className="grid min-w-0">
          <span className="truncate font-medium">{one.name}</span>
          <span className="truncate text-xs text-muted-foreground">
            {one.kind === "agent" ? `Agent · ${one.note}` : one.note}
          </span>
        </span>
      </span>
    ),
    onWrite: (text, replaced, caret, one) => {
      const { start } = replaced;
      const picked = one && { kind: one.kind, id: one.id, start, words: wordsFor(one, all) };
      write(rewrite(draft, text, replaced, caret, picked));
    },
  });
}
