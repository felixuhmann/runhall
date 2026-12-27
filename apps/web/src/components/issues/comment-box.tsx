import { createCommentInput } from "@company/shared";
import type { Issue } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import type { LucideIcon } from "lucide-react";
import { X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode, RefObject } from "react";
import { flushSync } from "react-dom";
import { PendingButton } from "@/components/buttons";
import { ErrorText } from "@/components/feedback";
import { PersonAvatar } from "@/components/names";
import { Button } from "@/components/ui/button";
import { Command, CommandItem, CommandList } from "@/components/ui/command";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { useShell } from "@/hooks/use-shell";
import { codeOf } from "@/lib/api";
import { mentionAt, newDraft, offered, toStored, withPick } from "@/lib/comments";
import type { CommentDraft, CommentDrafts, Named } from "@/lib/comments";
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
  const mentions = useMentions(draft, write, input);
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
    const body = createCommentInput.shape.body.safeParse(toStored(draft));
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
      className="grid gap-2 text-foreground"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <InputGroup>
        <InputGroupTextarea
          {...mentions.inputProps}
          ref={input}
          aria-label={label}
          placeholder="Write a comment, or @ to mention a teammate"
          value={draft.text}
          readOnly={save.isPending}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              submit();
            } else {
              mentions.onKeyDown(event);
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
      {mentions.list}
      {refused ? <ErrorText>{refused}</ErrorText> : null}
    </form>
  );
}

/** Offers teammates while someone types `@` and a name. The name stays in the text. */
function useMentions(
  draft: CommentDraft,
  write: (draft: CommentDraft) => void,
  input: RefObject<HTMLTextAreaElement | null>,
) {
  const { me, workspace } = useShell();
  const id = useId();
  const [caret, setCaret] = useState(0);
  const [isFocused, setIsFocused] = useState(false);
  const [chosen, setChosen] = useState("");
  /** Where the @ is whose list someone closed with Escape. */
  const [closed, setClosed] = useState<number | null>(null);
  const at = isFocused ? mentionAt(draft.text, caret) : null;
  const typed = at && at.start !== closed ? at : null;
  const { data, error } = useQuery({
    ...peopleQuery(workspace.id),
    enabled: typed !== null,
  });
  const people = typed
    ? offered(
        typed.letters,
        (data?.members ?? []).filter(({ userId }) => userId !== me.user.id),
      )
    : null;
  const current = people?.find(({ userId }) => userId === chosen) ?? people?.[0];
  const pick = (person: Named) => {
    if (!typed) {
      return;
    }
    const { caret: end, ...next } = withPick(draft, typed, person);
    // The next key can come at once, so the text and the caret change together.
    flushSync(() => {
      write({ ...draft, ...next });
      setCaret(end);
    });
    input.current?.focus();
    input.current?.setSelectionRange(end, end);
  };
  return {
    inputProps: {
      onChange: ({ target }: { target: HTMLTextAreaElement }) => {
        write({ ...draft, text: target.value });
        setCaret(target.selectionStart);
        setChosen("");
        if (closed !== null && target.value[closed] !== "@") {
          setClosed(null);
        }
      },
      onSelect: ({ currentTarget }: { currentTarget: HTMLTextAreaElement }) => {
        setCaret(currentTarget.selectionStart);
      },
      onFocus: () => {
        setIsFocused(true);
      },
      onBlur: () => {
        setIsFocused(false);
      },
      "aria-autocomplete": "list" as const,
      ...(people && { "aria-controls": id }),
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (!people || event.nativeEvent.isComposing) {
        return;
      }
      if (event.key === "Escape") {
        setClosed(typed?.start ?? null);
      } else if (current && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        const step = event.key === "ArrowDown" ? 1 : -1;
        const next = (people.indexOf(current) + step + people.length) % people.length;
        setChosen(people[next]?.userId ?? "");
      } else if (current && !event.shiftKey && (event.key === "Enter" || event.key === "Tab")) {
        pick(current);
      } else {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    },
    list: (
      <Popover open={people !== null}>
        <PopoverContent
          anchor={input}
          side="top"
          align="start"
          initialFocus={false}
          finalFocus={false}
          onMouseDown={(event) => {
            // The text keeps the focus.
            event.preventDefault();
          }}
        >
          {people && current ? (
            <Command
              shouldFilter={false}
              label="Teammates"
              value={current.userId}
              onValueChange={setChosen}
            >
              <CommandList id={id}>
                {people.map((person) => (
                  <Option
                    key={person.userId}
                    value={person.userId}
                    input={input}
                    isCurrent={person === current}
                    onSelect={() => {
                      pick(person);
                    }}
                  >
                    <PersonAvatar name={person.name} />
                    <span className="grid min-w-0">
                      <span className="truncate">{person.name}</span>
                      <span className="truncate text-xs text-muted-foreground">{person.email}</span>
                    </span>
                  </Option>
                ))}
              </CommandList>
            </Command>
          ) : (
            <p role="status" className="text-muted-foreground">
              {error ? explain(error) : data ? "No matching teammate." : "Looking up names…"}
            </p>
          )}
        </PopoverContent>
      </Popover>
    ),
  };
}

/** Tells a screen reader which one the keys are on, because the focus stays in the text. */
function Option({
  value,
  input,
  isCurrent,
  onSelect,
  children,
}: {
  value: string;
  input: RefObject<HTMLTextAreaElement | null>;
  isCurrent: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  const item = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = input.current;
    if (!isCurrent || !box || !item.current) {
      return;
    }
    box.setAttribute("aria-activedescendant", item.current.id);
    return () => {
      box.removeAttribute("aria-activedescendant");
    };
  }, [input, isCurrent]);
  return (
    <CommandItem ref={item} value={value} onSelect={onSelect}>
      {children}
    </CommandItem>
  );
}
