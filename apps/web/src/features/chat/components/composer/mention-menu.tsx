import { useAui, useAuiState } from "@assistant-ui/react";
import type { MentionChoice } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { UserRound } from "lucide-react";
import { useEffect, useId, useState } from "react";
import type { KeyboardEvent, RefObject, SyntheticEvent } from "react";
import { mentionsQuery } from "@/features/chat/api/queries";
import { addressedTo, isFor, offeredFor } from "@/features/chat/model/mentions";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

/** Offers agents and teammates while a message begins with `@`. */
export function useMentionMenu({
  agentId,
  shared,
  choice,
  choose,
  input,
}: {
  agentId: string;
  shared: boolean;
  choice: MentionChoice | undefined;
  choose: (choice: MentionChoice | undefined) => void;
  input: RefObject<HTMLTextAreaElement | null>;
}) {
  const { workspace } = useShell();
  const aui = useAui();
  const text = useAuiState(({ composer }) => composer.text);
  const [isDismissed, dismiss] = useState(false);
  const [index, highlight] = useState(0);
  const id = useId();
  const picked = choice && isFor(text, choice, shared) ? choice : undefined;
  const show = !picked && !isDismissed && text.startsWith("@");
  const { data, error } = useQuery({
    ...mentionsQuery(workspace.id, agentId, shared),
    enabled: show,
  });
  const matches = offeredFor(text, data ?? [], agentId);
  const active = index < matches.length ? index : 0;
  const isLoading = !data && !error;
  const isOpen = show && (matches.length > 0 || isLoading || !/\s/u.test(text));
  const select = (item: MentionChoice) => {
    choose(item);
    aui.composer.setText(addressedTo(item, text));
    input.current?.focus();
  };
  useEffect(() => {
    if (isOpen) {
      document.getElementById(id + active)?.scrollIntoView({ block: "nearest" });
    }
  }, [active, isOpen, id]);
  return {
    /** Says whom the message is for. */
    receiver: picked ? (
      <p role="status" className="px-5 pt-3 text-xs text-muted-foreground">
        {picked.kind === "agent"
          ? `A request to hand this over to ${picked.name}.`
          : `A note to ${picked.name}. It starts no work.`}
      </p>
    ) : null,
    menu: isOpen ? (
      <div className="absolute inset-x-0 bottom-full z-10 mb-2 max-h-[35vh] overflow-y-auto rounded-xl border bg-popover p-1 text-sm text-popover-foreground shadow-md">
        {matches.length === 0 ? (
          <p className="p-3 text-muted-foreground" role="status">
            {whyEmpty(error, isLoading, shared)}
          </p>
        ) : null}
        <Choices id={id} choices={matches} active={active} onSelect={select} />
      </div>
    ) : null,
    inputProps: {
      ...(isOpen && {
        "aria-controls": id,
        "aria-activedescendant": matches.length ? id + active : undefined,
      }),
      onChange: ({ currentTarget: { value } }: SyntheticEvent<HTMLTextAreaElement>) => {
        highlight(0);
        // Closing the list means that this is no name, until another @ begins the text.
        if (!value.startsWith("@")) {
          dismiss(false);
        }
        if (choice && !value.startsWith("@" + choice.name + " ")) {
          choose(undefined);
        }
      },
      onKeyDownCapture: (event: KeyboardEvent<HTMLTextAreaElement>) => {
        const { key, shiftKey } = event;
        if (!isOpen || event.nativeEvent.isComposing) {
          return;
        }
        if (key === "Escape") {
          dismiss(true);
        } else if (matches.length && (key === "ArrowDown" || key === "ArrowUp")) {
          const step = key === "ArrowDown" ? 1 : -1;
          highlight((active + step + matches.length) % matches.length);
        } else if (matches[active] && !shiftKey && (key === "Enter" || key === "Tab")) {
          select(matches[active]);
        } else if (!(isLoading && key === "Enter" && !shiftKey)) {
          // Nothing is sent before it is known whether it begins with a name.
          return;
        }
        event.stopPropagation();
        event.preventDefault();
      },
    },
  };
}

function whyEmpty(error: Error | null, isLoading: boolean, shared: boolean) {
  if (error) {
    return explain(error);
  }
  if (isLoading) {
    return "Looking up names…";
  }
  return shared ? "No matching agent or teammate." : "No matching agent.";
}

const Choices = ({
  id,
  choices,
  active,
  onSelect,
}: {
  id: string;
  choices: Array<MentionChoice>;
  active: number;
  onSelect: (item: MentionChoice) => void;
}) => (
  <div id={id} role="listbox" aria-label="Address a message">
    {choices.map((item, i) => (
      <button
        type="button"
        role="option"
        aria-selected={active === i}
        id={id + i}
        key={item.id}
        tabIndex={-1}
        className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-accent aria-selected:bg-accent"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => onSelect(item)}
      >
        {item.kind === "agent" ? (
          <span aria-hidden>{item.face}</span>
        ) : (
          <UserRound className="size-4 shrink-0" aria-hidden />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{item.name}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {item.kind === "agent" ? item.job : item.email}
          </span>
        </span>
        <span className="text-xs text-muted-foreground">
          {item.kind === "agent" ? "Hand over" : "Note"}
        </span>
      </button>
    ))}
  </div>
);
