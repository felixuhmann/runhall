import { searchPagesInput } from "@company/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  FileText,
  Inbox,
  MessageCircleQuestion,
  Plus,
  Search,
  Settings,
  Trash2,
} from "lucide-react";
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
import { Kbd } from "@/components/ui/kbd";
import { SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { askPath } from "@/lib/ask";
import { explain } from "@/lib/messages";
import { newPagePath, pagePath } from "@/lib/pages";
import { searchQuery } from "@/lib/queries";

/** Opens with a click or with Command or Control and K. */
export function SearchMenu({ workspaceId }: { workspaceId: string }) {
  const [isOpen, setIsOpen] = useState(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setIsOpen((wasOpen) => !wasOpen);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        aria-label="Search"
        onClick={() => {
          setIsOpen(true);
        }}
      >
        <Search aria-hidden />
        <span className="flex-1">Search</span>
        <Kbd aria-hidden>⌘K</Kbd>
      </SidebarMenuButton>
      <CommandDialog
        open={isOpen}
        onOpenChange={setIsOpen}
        title="Search"
        description="Find a page by its words, or go to a screen."
      >
        <SearchPanel
          workspaceId={workspaceId}
          onDone={() => {
            setIsOpen(false);
          }}
        />
      </CommandDialog>
    </SidebarMenuItem>
  );
}

const TYPING_MS = 200;

function SearchPanel({ workspaceId, onDone }: { workspaceId: string; onDone: () => void }) {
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
  const screens = [
    { label: "Inbox", icon: Inbox, to: `${base}/inbox` },
    { label: "Ask", icon: MessageCircleQuestion, to: askPath(workspaceId) },
    { label: "New page", icon: Plus, to: newPagePath(workspaceId, workspaceId) },
    { label: "Trash", icon: Trash2, to: `${base}/brain/trash` },
    { label: "Settings", icon: Settings, to: `${base}/settings` },
  ].filter(({ label }) => label.toLowerCase().includes(text.trim().toLowerCase()));

  const open = (to: string) => {
    onDone();
    void navigate(to);
  };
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
                  open(pagePath(workspaceId, id));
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
            {screens.map(({ label, icon: Icon, to }) => (
              <CommandItem
                key={to}
                value={label}
                onSelect={() => {
                  open(to);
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
