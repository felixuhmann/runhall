import { issueKey, salesKind, searchInput } from "@company/shared";
import type { IssueMatch, SalesKind, SalesMatch, SearchResults } from "@company/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  Bot,
  Box,
  CircleDot,
  Clock,
  FileText,
  Goal,
  Inbox,
  ListTodo,
  Plus,
  Settings,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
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
import { agentsPath } from "@/features/agents/model/address";
import { conversationPath } from "@/features/chat/model/address";
import { NewCompanyDialog } from "@/features/customers/components/new-company-dialog";
import {
  customerPath,
  customerViewName,
  customersPath,
  salesPath,
} from "@/features/customers/model/address";
import { customerIcon } from "@/features/customers/parts/icons";
import { NewContactDialog } from "@/features/customers/parts/new-contact-dialog";
import { NewDealDialog } from "@/features/deals/components/new-deal-dialog";
import { dealPath } from "@/features/deals/model/address";
import { followUpsPath, issuePath, issuesPath } from "@/features/issues/model/address";
import { StatusIcon } from "@/features/issues/parts/icons";
import { pagePath } from "@/features/pages/model/address";
import { useNewPage } from "@/features/pages/parts/use-new-page";
import { AgentFace } from "@/features/people/parts/names";
import { objectivesPath, projectPath, projectsPath } from "@/features/projects/model/address";
import { routinePath } from "@/features/routines/model/routines";
import { searchQuery } from "@/features/search/api/queries";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { cn } from "@/lib/utils";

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
  const { me } = useShell();
  const [making, setMaking] = useState<SalesKind | null>(null);
  const stop = () => {
    setMaking(null);
  };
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
    <>
      <CommandDialog
        open={isOpen}
        onOpenChange={onOpenChange}
        title="Search"
        description="Find a page, an issue, a project, an objective, a company, a contact, a deal, a routine or a thread by its words or by what it says, or go to a screen."
      >
        <SearchPanel
          workspaceId={workspaceId}
          onNewPage={() => {
            create(null);
          }}
          onNew={setMaking}
          onDone={() => {
            onOpenChange(false);
          }}
        />
      </CommandDialog>
      {making === "company" ? <NewCompanyDialog onClose={stop} /> : null}
      {making === "contact" ? <NewContactDialog onClose={stop} /> : null}
      {making === "deal" ? (
        <NewDealDialog
          start={{ stageId: null, companyId: null, ownerId: me.user.id }}
          pathOf={({ id }) => dealPath(workspaceId, id)}
          onClose={stop}
        />
      ) : null}
    </>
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

function IssueResults({
  issues,
  prefix,
  onOpen,
}: {
  issues: Array<IssueMatch>;
  prefix: string;
  onOpen: (number: number) => void;
}) {
  return issues.length > 0 ? (
    <CommandGroup heading="Issues">
      {issues.map(({ id, number, title, status, snippet }) => (
        <CommandItem
          key={id}
          value={id}
          onSelect={() => {
            onOpen(number);
          }}
        >
          <StatusIcon status={status} />
          <span className="grid min-w-0 flex-1 grid-cols-1">
            <span className="truncate">
              <span className="text-muted-foreground">{issueKey(prefix, number)}</span> {title}
            </span>
            {snippet.length > 0 ? (
              <span className="truncate text-xs text-muted-foreground">
                <Marked parts={snippet} />
              </span>
            ) : null}
          </span>
        </CommandItem>
      ))}
    </CommandGroup>
  ) : null;
}

/** With the company of a contact or a deal, which tells two with one name apart. */
function SalesResults({
  kind,
  found,
  onOpen,
}: {
  kind: SalesKind;
  found: Array<SalesMatch>;
  onOpen: (id: string) => void;
}) {
  const Icon = customerIcon[kind];
  return found.length > 0 ? (
    <CommandGroup heading={customerViewName[kind].all}>
      {found.map(({ id, name, company, snippet }) => (
        <CommandItem
          key={id}
          value={id}
          onSelect={() => {
            onOpen(id);
          }}
        >
          <Icon aria-hidden />
          <span className="grid min-w-0 flex-1 grid-cols-1">
            <span className="truncate">{name}</span>
            {company || snippet.length > 0 ? (
              <span className="flex text-xs text-muted-foreground">
                {company ? (
                  <span
                    className={cn(
                      "shrink-0 truncate",
                      snippet.length > 0 ? "max-w-2/5" : "max-w-full",
                    )}
                  >
                    {company.name}
                  </span>
                ) : null}
                <span className="truncate whitespace-pre">
                  {company && snippet.length > 0 ? " · " : null}
                  <Marked parts={snippet} />
                </span>
              </span>
            ) : null}
          </span>
        </CommandItem>
      ))}
    </CommandGroup>
  ) : null;
}

const TYPING_MS = 200;

function SearchPanel({
  workspaceId,
  onNewPage,
  onNew,
  onDone,
}: {
  workspaceId: string;
  onNewPage: () => void;
  onNew: (kind: SalesKind) => void;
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
  const { pages, issuePrefix, issues, projects, objectives, routines, threads, ...found } =
    (text.trim() && search.data) || {
      pages: [],
      issuePrefix: "",
      issues: [],
      projects: [],
      objectives: [],
      companies: [],
      contacts: [],
      deals: [],
      routines: [],
      threads: [],
    };
  const sales = { company: found.companies, contact: found.contacts, deal: found.deals };
  const isNamed = issues[0]?.isExact === true;
  const isOld = query !== text || search.isPlaceholderData;
  const isSettled = query === text && !search.isFetching;
  // Enter opens the best match, not the one that was selected among the results before.
  const [chosen, setChosen] = useState<{ id: string; among: SearchResults | undefined }>({
    id: "",
    among: undefined,
  });
  const best = (
    (isNamed ? issues[0] : pages[0]) ??
    issues[0] ??
    projects[0] ??
    objectives[0] ??
    salesKind.options.flatMap((kind) => sales[kind])[0] ??
    routines[0] ??
    threads[0]
  )?.id;
  const selected = chosen.among === search.data ? chosen.id : (best ?? chosen.id);

  const base = `/w/${workspaceId}`;
  const goTo = (to: string) => () => void navigate(to);
  const screens = [
    { label: "Inbox", icon: Inbox, run: goTo(`${base}/inbox`) },
    { label: "Issues", icon: CircleDot, run: goTo(issuesPath(workspaceId)) },
    { label: "Projects", icon: Box, run: goTo(projectsPath(workspaceId)) },
    { label: "Objectives", icon: Goal, run: goTo(objectivesPath(workspaceId)) },
    { label: "Sales", icon: customerIcon.deal, run: goTo(salesPath(workspaceId)) },
    {
      label: "Companies",
      icon: customerIcon.company,
      run: goTo(customersPath(workspaceId, "company")),
    },
    {
      label: "Contacts",
      icon: customerIcon.contact,
      run: goTo(customersPath(workspaceId, "contact")),
    },
    { label: "Deals", icon: customerIcon.deal, run: goTo(customersPath(workspaceId, "deal")) },
    { label: "Follow-ups", icon: ListTodo, run: goTo(followUpsPath(workspaceId, "all")) },
    { label: "Agents", icon: Bot, run: goTo(agentsPath(workspaceId)) },
    { label: "New page", icon: Plus, run: onNewPage },
    ...salesKind.options.map((kind) => ({
      label: `New ${kind}`,
      icon: Plus,
      run: () => {
        onNew(kind);
      },
    })),
    { label: "Trash", icon: Trash2, run: goTo(`${base}/brain/trash`) },
    { label: "Settings", icon: Settings, run: goTo(`${base}/settings`) },
  ].filter(({ label }) => label.toLowerCase().includes(text.trim().toLowerCase()));

  const issueResults = (
    <IssueResults
      issues={issues}
      prefix={issuePrefix}
      onOpen={(number) => {
        onDone();
        void navigate(issuePath(workspaceId, number, { view: "all" }));
      }}
    />
  );
  return (
    <Command
      shouldFilter={false}
      label="Search"
      value={selected}
      onValueChange={(id) => {
        setChosen({ id, among: search.data });
      }}
      onKeyDown={(event) => {
        // These results are of the words before. A screen fits the words of now.
        if (event.key === "Enter" && isOld && !screens.some(({ label }) => label === selected)) {
          event.preventDefault();
        }
      }}
    >
      <CommandInput
        value={text}
        onValueChange={setText}
        maxLength={200}
        placeholder="Search pages, issues, projects, sales, routines and threads, or go to…"
      />
      <CommandList>
        <CommandEmpty>
          {search.error
            ? explain(search.error)
            : isSettled
              ? `Nothing found for “${query}”.`
              : "Searching…"}
        </CommandEmpty>
        {isNamed ? issueResults : null}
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
                <span className="grid min-w-0 flex-1 grid-cols-1">
                  <span className="truncate">{title}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    <Marked parts={snippet} />
                  </span>
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
        {isNamed ? null : issueResults}
        {(
          [
            { kind: "project", heading: "Projects", icon: Box, found: projects },
            { kind: "objective", heading: "Objectives", icon: Goal, found: objectives },
          ] as const
        ).map(({ kind, heading, icon: Icon, found }) =>
          found.length > 0 ? (
            <CommandGroup key={kind} heading={heading}>
              {found.map(({ id, name, summary }) => (
                <CommandItem
                  key={id}
                  value={id}
                  onSelect={() => {
                    onDone();
                    void navigate(projectPath(workspaceId, { kind, id }));
                  }}
                >
                  <Icon aria-hidden />
                  <span className="grid min-w-0 flex-1 grid-cols-1">
                    <span className="truncate">{name}</span>
                    {summary ? (
                      <span className="truncate text-xs text-muted-foreground">{summary}</span>
                    ) : null}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null,
        )}
        {salesKind.options.map((kind) => (
          <SalesResults
            key={kind}
            kind={kind}
            found={sales[kind]}
            onOpen={(id) => {
              onDone();
              void navigate(customerPath(workspaceId, { kind, id }));
            }}
          />
        ))}
        {routines.length > 0 ? (
          <CommandGroup heading="Routines">
            {routines.map(({ id, name, agent, snippet }) => (
              <CommandItem
                key={id}
                value={id}
                onSelect={() => {
                  onDone();
                  void navigate(routinePath(workspaceId, id));
                }}
              >
                <Clock aria-hidden />
                <span className="grid min-w-0 flex-1 grid-cols-1">
                  <span className="truncate">{name}</span>
                  <span className="flex text-xs text-muted-foreground">
                    <span className="max-w-2/5 shrink-0 truncate">{agent.name}</span>
                    <span className="truncate whitespace-pre">
                      {" · "}
                      <Marked parts={snippet} />
                    </span>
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
