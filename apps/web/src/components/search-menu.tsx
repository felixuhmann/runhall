import { searchInput } from "@company/shared";
import type { SearchResults } from "@company/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Bot, CircleDot, FileText, Inbox, Plus, Settings, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { AgentFace } from "@/components/names";
import { Badge } from "@/components/ui/badge";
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
import { conversationPath } from "@/lib/conversations";
import { issuesPath } from "@/lib/issues";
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
      description="Find a page or a thread by its words or by what it says, or go to a screen."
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

/** Only the last words before the first hit, so that the hit stays in view on one line. */
const Marked = ({ parts }: { parts: SearchResults["threads"][number]["snippet"] }) =>
  parts.map(({ text, hit }, index) =>
    hit ? (
      <mark key={index}>{text}</mark>
    ) : index === 0 && parts.length > 1 ? (
      text.replace(/^.+(?=\s\S.{15,}$)/su, "…")
    ) : (
      text
    ),
  );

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

  const input = searchInput.safeParse({ query });
  const search = useQuery({
    ...searchQuery(workspaceId, input.data?.query ?? ""),
    enabled: input.success,
    placeholderData: keepPreviousData,
  });
  const { pages, threads } = (text.trim() && search.data) || { pages: [], threads: [] };
  const isSettled = query === text && !search.isFetching;
  // Enter opens the best match, not the one that was selected among the results before.
  const [chosen, setChosen] = useState<{ id: string; among: SearchResults | undefined }>({
    id: "",
    among: undefined,
  });
  const best = pages[0]?.id ?? threads[0]?.id;
  const selected = chosen.among === search.data ? chosen.id : (best ?? chosen.id);

  const base = `/w/${workspaceId}`;
  const goTo = (to: string) => () => void navigate(to);
  const screens = [
    { label: "Inbox", icon: Inbox, run: goTo(`${base}/inbox`) },
    { label: "Issues", icon: CircleDot, run: goTo(issuesPath(workspaceId)) },
    { label: "Agents", icon: Bot, run: goTo(agentsPath(workspaceId)) },
    { label: "New page", icon: Plus, run: onNewPage },
    { label: "Trash", icon: Trash2, run: goTo(`${base}/brain/trash`) },
    { label: "Settings", icon: Settings, run: goTo(`${base}/settings`) },
  ].filter(({ label }) => label.toLowerCase().includes(text.trim().toLowerCase()));

  return (
    <Command
      shouldFilter={false}
      label="Search"
      value={selected}
      onValueChange={(id) => {
        setChosen({ id, among: search.data });
      }}
    >
      <CommandInput
        value={text}
        onValueChange={setText}
        maxLength={200}
        placeholder="Search pages and threads, or go to…"
      />
      <CommandList>
        <CommandEmpty>
          {search.error
            ? explain(search.error)
            : isSettled
              ? `Nothing found for “${query}”.`
              : "Searching…"}
        </CommandEmpty>
        {pages.length > 0 ? (
          <CommandGroup heading="Pages">
            {pages.map(({ id, title, snippet }) => (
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
                    <Marked parts={snippet} />
                  </span>
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
        {threads.length > 0 ? (
          <CommandGroup heading="Threads">
            {threads.map(({ id, title, agent, snippet, copiedFrom, isTask }) => (
              <CommandItem
                key={id}
                value={id}
                onSelect={() => {
                  onDone();
                  void navigate(conversationPath(workspaceId, agent.id, id));
                }}
              >
                <AgentFace face={agent.face} />
                <span className="grid min-w-0 flex-1 grid-cols-1">
                  <span className="truncate">{title}</span>
                  <span className="flex text-xs text-muted-foreground">
                    <span className="max-w-2/5 shrink-0 truncate">{agent.name}</span>
                    {snippet.length > 0 ? (
                      <span className="truncate whitespace-pre">
                        {" · "}
                        {copiedFrom ? `${copiedFrom}, copied: ` : null}
                        <Marked parts={snippet} />
                      </span>
                    ) : null}
                  </span>
                </span>
                {isTask ? <Badge variant="outline">Task</Badge> : null}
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
