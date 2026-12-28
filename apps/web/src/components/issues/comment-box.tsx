import { createCommentInput } from "@company/shared";
import type { Issue } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import type { LucideIcon } from "lucide-react";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { PendingButton } from "@/components/buttons";
import { useTypedMenu } from "@/components/chat/typed-menu";
import { ErrorText } from "@/components/feedback";
import { PersonAvatar } from "@/components/names";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";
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
import { explain } from "@/lib/messages";
import { peopleQuery, useIssueChange } from "@/lib/queries";

function explainComment(error: unknown) {
  switch (codeOf(error)) {
    case "not_found":
      return "The issue is in Trash or the comment was deleted, so this was not saved. You can still copy your words.";
    case "invalid":
      return "Someone you mention is no longer in the workspace, so this was not saved. Take out the name and try again.";
    default:
      return explain(error);
  }
}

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
  const { inputProps, menu } = useMentionMenu(draft, write, input);
  const save = useIssueChange(workspace.id, number, ({ id, body }: { id: string; body: string }) =>
    send(id, body),
  );
  useEffect(() => {
    if (isFocused) {
      input.current?.focus();
      input.current?.setSelectionRange(input.current.value.length, input.current.value.length);
    }
  }, [isFocused]);
  const submit = () => {
    if (save.isPending) {
      return;
    }
    const body = createCommentInput.shape.body.safeParse(withLinks(toStored(draft), location));
    if (!body.success) {
      setProblem(body.error.issues[0]?.message ?? null);
      return;
    }
    setProblem(null);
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
        submit();
      }}
    >
      {menu}
      <InputGroup>
        <InputGroupTextarea
          {...inputProps}
          ref={input}
          aria-label={label}
          placeholder="Write a comment, or @ to mention a teammate"
          value={draft.text}
          readOnly={save.isPending}
          onChange={(event) => {
            inputProps.onChange(event);
            write(rewrite(draft, event.target.value));
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              submit();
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
              disabled={save.isPending}
              onClick={() => {
                drafts.set(name, null);
                onCancel();
              }}
            >
              <X aria-hidden data-icon="inline-start" />
              Cancel
            </Button>
          ) : null}
          <PendingButton type="submit" size="sm" icon={icon} pending={save.isPending}>
            {action}
          </PendingButton>
        </InputGroupAddon>
      </InputGroup>
      {refused ? <ErrorText>{refused}</ErrorText> : null}
    </form>
  );
}

/** Offers teammates while someone types `@` and a name. */
function useMentionMenu(
  draft: CommentDraft,
  write: (draft: CommentDraft) => void,
  input: RefObject<HTMLTextAreaElement | null>,
) {
  const { me, workspace } = useShell();
  const { data, isPending, error } = useQuery(peopleQuery(workspace.id));
  const members = data?.members ?? [];
  return useTypedMenu({
    input,
    text: draft.text,
    typedAt: mentionAt,
    label: "Teammates",
    isPending,
    find: (letters) => {
      const others = members.filter(({ userId }) => userId !== me.user.id);
      const people = offered(letters, others)?.map((person) => ({ ...person, id: person.userId }));
      if (people?.length === 0) {
        return error ? explain(error) : "No matching teammate.";
      }
      return people ?? [];
    },
    wordsFor: (person) => wordsFor(person, members),
    draw: ({ name, email }) => (
      <span className="flex min-w-0 items-center gap-3">
        <PersonAvatar name={name} />
        <span className="grid min-w-0">
          <span className="truncate font-medium">{name}</span>
          <span className="truncate text-xs text-muted-foreground">{email}</span>
        </span>
      </span>
    ),
    onWrite: (text, person) => {
      write(
        rewrite(draft, text, person && { userId: person.userId, words: wordsFor(person, members) }),
      );
    },
  });
}
