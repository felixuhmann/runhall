import { issueKey } from "@company/shared";
import type { ProjectKind, SalesKind, SearchResults } from "@company/shared";
import { Box, Clock, FileText, Goal } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { CommandGroup, CommandItem } from "@/components/ui/command";
import { conversationPath } from "@/features/chat/model/address";
import { customerPath, customerViewName } from "@/features/customers/model/address";
import { customerIcon } from "@/features/customers/parts/icons";
import { issuePath } from "@/features/issues/model/address";
import { StatusIcon } from "@/features/issues/parts/icons";
import { pagePath } from "@/features/pages/model/address";
import { AgentFace } from "@/features/people/parts/names";
import { projectPath } from "@/features/projects/model/address";
import { routinePath } from "@/features/routines/model/routines";
import { cn } from "@/lib/utils";

interface Results<Found extends keyof SearchResults> {
  workspaceId: string;
  found: SearchResults[Found];
  onOpen: (path: string) => void;
}
type Snippet = SearchResults["threads"][number]["snippet"];

/** One list of results under its name, or nothing. */
const Group = ({ heading, children }: { heading: string; children: Array<ReactNode> }) =>
  children.length > 0 ? <CommandGroup heading={heading}>{children}</CommandGroup> : null;

function Result({
  id,
  icon,
  title,
  about,
  end,
  onOpen,
}: {
  id: string;
  icon: ReactNode;
  title: ReactNode;
  /** The line below the title. */
  about: ReactNode;
  end?: ReactNode;
  onOpen: () => void;
}) {
  return (
    <CommandItem value={id} onSelect={onOpen}>
      {icon}
      <span className="grid min-w-0 flex-1 grid-cols-1">
        <span className="truncate">{title}</span>
        {about}
      </span>
      {end}
    </CommandItem>
  );
}

/** Only the last words before the first hit, so that the hit stays in view on one line. */
const Marked = ({ parts }: { parts: Snippet }) =>
  parts.map(({ text, hit }, index) => {
    if (hit) {
      return <mark key={index}>{text}</mark>;
    }
    return index === 0 && parts.length > 1 ? text.replace(/^.+(?=\s\S.{15,}$)/su, "…") : text;
  });

const Line = ({ children }: { children: ReactNode }) => (
  <span className="truncate text-xs text-muted-foreground">{children}</span>
);

/** Whom or what a result belongs to, which tells two with one name apart, and the words that fit. */
const LineOf = ({
  name,
  isAlone = false,
  children,
}: {
  name: string;
  /** Has the whole line. */
  isAlone?: boolean;
  children: ReactNode;
}) => (
  <span className="flex text-xs text-muted-foreground">
    <span className={cn("shrink-0 truncate", isAlone ? "max-w-full" : "max-w-2/5")}>{name}</span>
    {children}
  </span>
);
const AfterName = ({ children }: { children: ReactNode }) => (
  <span className="truncate whitespace-pre">
    {" · "}
    {children}
  </span>
);

export const PageResults = ({ workspaceId, found, onOpen }: Results<"pages">) => (
  <Group heading="Pages">
    {found.map(({ id, title, snippet }) => (
      <Result
        key={id}
        id={id}
        icon={<FileText aria-hidden />}
        title={title}
        about={
          <Line>
            <Marked parts={snippet} />
          </Line>
        }
        onOpen={() => {
          onOpen(pagePath(workspaceId, id));
        }}
      />
    ))}
  </Group>
);

export const IssueResults = ({
  workspaceId,
  found,
  prefix,
  onOpen,
}: Results<"issues"> & { prefix: string }) => (
  <Group heading="Issues">
    {found.map(({ id, number, title, status, snippet }) => (
      <Result
        key={id}
        id={id}
        icon={<StatusIcon status={status} />}
        title={
          <>
            <span className="text-muted-foreground">{issueKey(prefix, number)}</span> {title}
          </>
        }
        about={
          snippet.length > 0 ? (
            <Line>
              <Marked parts={snippet} />
            </Line>
          ) : null
        }
        onOpen={() => {
          onOpen(issuePath(workspaceId, number, { view: "all" }));
        }}
      />
    ))}
  </Group>
);

const projectLooks = {
  project: { heading: "Projects", icon: Box },
  objective: { heading: "Objectives", icon: Goal },
};

export function ProjectResults({
  workspaceId,
  kind,
  found,
  onOpen,
}: Results<"projects"> & { kind: ProjectKind }) {
  const { heading, icon: Icon } = projectLooks[kind];
  return (
    <Group heading={heading}>
      {found.map(({ id, name, summary }) => (
        <Result
          key={id}
          id={id}
          icon={<Icon aria-hidden />}
          title={name}
          about={summary ? <Line>{summary}</Line> : null}
          onOpen={() => {
            onOpen(projectPath(workspaceId, { kind, id }));
          }}
        />
      ))}
    </Group>
  );
}

/** Where a contact works, or whom a deal is with, and the words that fit. */
function AboutSales({ company, snippet }: SearchResults["deals"][number]) {
  const words = snippet.length > 0 ? <Marked parts={snippet} /> : null;
  if (company) {
    return (
      <LineOf name={company.name} isAlone={words === null}>
        {words ? <AfterName>{words}</AfterName> : null}
      </LineOf>
    );
  }
  return words ? (
    <span className="truncate text-xs whitespace-pre text-muted-foreground">{words}</span>
  ) : null;
}

export function SalesResults({
  workspaceId,
  kind,
  found,
  onOpen,
}: Results<"deals"> & { kind: SalesKind }) {
  const Icon = customerIcon[kind];
  return (
    <Group heading={customerViewName[kind].all}>
      {found.map((match) => (
        <Result
          key={match.id}
          id={match.id}
          icon={<Icon aria-hidden />}
          title={match.name}
          about={<AboutSales {...match} />}
          onOpen={() => {
            onOpen(customerPath(workspaceId, { kind, id: match.id }));
          }}
        />
      ))}
    </Group>
  );
}

export const RoutineResults = ({ workspaceId, found, onOpen }: Results<"routines">) => (
  <Group heading="Routines">
    {found.map(({ id, name, agent, snippet }) => (
      <Result
        key={id}
        id={id}
        icon={<Clock aria-hidden />}
        title={name}
        about={
          <LineOf name={agent.name}>
            <AfterName>
              <Marked parts={snippet} />
            </AfterName>
          </LineOf>
        }
        onOpen={() => {
          onOpen(routinePath(workspaceId, id));
        }}
      />
    ))}
  </Group>
);

export const ThreadResults = ({ workspaceId, found, onOpen }: Results<"threads">) => (
  <Group heading="Threads">
    {found.map(({ id, title, agent, snippet, copiedFrom, isTask }) => (
      <Result
        key={id}
        id={id}
        icon={<AgentFace face={agent.face} />}
        title={title}
        about={
          <LineOf name={agent.name}>
            {snippet.length > 0 ? (
              <AfterName>
                {copiedFrom ? `${copiedFrom}, copied: ` : null}
                <Marked parts={snippet} />
              </AfterName>
            ) : null}
          </LineOf>
        }
        end={isTask ? <Badge variant="outline">Task</Badge> : null}
        onOpen={() => {
          onOpen(conversationPath(workspaceId, agent.id, id));
        }}
      />
    ))}
  </Group>
);
