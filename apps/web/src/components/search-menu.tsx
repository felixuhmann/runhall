import { searchPagesInput } from "@company/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Bot, FileText, Inbox, MessageCircleQuestion, Plus, Settings, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { agentsPath } from "@/lib/agents";
import { askPath } from "@/lib/ask";
import { explain } from "@/lib/messages";
import { useNewPage } from "@/lib/new-page";
import { pagePath } from "@/lib/pages";
import { searchQuery } from "@/lib/queries";

/** Opens with a click or with Command or Control and K. */
export function SearchMenu({
  workspaceId,
  isOpen,
  onOpenChange,
}: {
  workspaceId: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}) {
  // Here, because the panel is gone before the page is there.
  const { create } = useNewPage(workspaceId);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "k" && !event.shiftKey && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        onOpenChange(!isOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [isOpen, onOpenChange]);
  return (
    <CommandDialog
      open={isOpen}
      onOpenChange={onOpenChange}
      title="Search"
      description="Find a page by its words, or go to a screen."
    >
      <SearchPanel
        workspaceId={workspaceId}
        onNewPage={() => {
          create(null);
        }}
        onDone={() => {
          onOpenChange(false);
        }}
      />
    </CommandDialog>
  );
}

const TYPING_MS = 200;

function SearchPanel({
  workspaceId,
  onNewPage,
  onDone,
}: {
  workspaceId: string;
  onNewPage: () => void;
  onDone: () => void;
}) {
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(text);
    }, TYPING_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [text]);

  const input = searchPagesInput.safeParse({ query });
  const search = useQuery({
    ...searchQuery(workspaceId, input.data?.query ?? ""),
    enabled: input.success,
    placeholderData: keepPreviousData,
  });
  const matches = text.trim() ? (search.data ?? []) : [];
  const isSettled = query === text && !search.isFetching;

  const base = `/w/${workspaceId}`;
  const goTo = (to: string) => () => void navigate(to);
  const screens = [
    { label: "Inbox", icon: Inbox, run: goTo(`${base}/inbox`) },
    { label: "Ask", icon: MessageCircleQuestion, run: goTo(askPath(workspaceId)) },
    { label: "Agents", icon: Bot, run: goTo(agentsPath(workspaceId)) },
    { label: "New page", icon: Plus, run: onNewPage },
    { label: "Trash", icon: Trash2, run: goTo(`${base}/brain/trash`) },
    { label: "Settings", icon: Settings, run: goTo(`${base}/settings`) },
  ].filter(({ label }) => label.toLowerCase().includes(text.trim().toLowerCase()));

  return (
    <Command shouldFilter={false} label="Search">
      <CommandInput
        value={text}
        onValueChange={setText}
        maxLength={200}
        placeholder="Search pages or go to…"
      />
      <CommandList>
        <CommandEmpty>
          {search.error
            ? explain(search.error)
            : isSettled
              ? `No page mentions “${query}”.`
              : "Searching…"}
        </CommandEmpty>
        {matches.length > 0 ? (
          <CommandGroup heading="Pages">
            {matches.map(({ id, title, snippet }) => (
              <CommandItem
                key={id}
                value={id}
                onSelect={() => {
                  onDone();
                  void navigate(pagePath(workspaceId, id));
                }}
              >
                <FileText aria-hidden />
                <span className="grid min-w-0">
                  <span className="truncate">{title}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {snippet.map(({ text: part, hit }, index) =>
                      hit ? <mark key={index}>{part}</mark> : part,
                    )}
                  </span>
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
        {screens.length > 0 ? (
          <CommandGroup heading="Go to">
            {screens.map(({ label, icon: Icon, run }) => (
              <CommandItem
                key={label}
                value={label}
                onSelect={() => {
                  onDone();
                  run();
                }}
              >
                <Icon aria-hidden />
                {label}
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
      </CommandList>
    </Command>
  );
}
