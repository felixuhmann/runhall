import type { Change } from "@company/shared";
import {
  ArchiveRestore,
  Box,
  CircleDot,
  Clock,
  FilePen,
  Handshake,
  Laptop,
  MessageSquareDot,
  MessageSquareShare,
  Monitor,
  NotebookPen,
  Paperclip,
  Plug,
  Tag,
  Trash2,
  Upload,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { use } from "react";
import { Link } from "react-router";
import { agentNotePath } from "@/features/agents/model/address";
import { SentFiles } from "@/features/chat/components/files";
import {
  CustomerLink,
  ImportLink,
  IssueLink,
  ItemLink,
  ProjectLink,
  ThreadLink,
} from "@/features/chat/components/messages/work/links";
import { OpenLink, Opens, PlainLine, link } from "@/features/chat/components/messages/work/opens";
import { StepResult } from "@/features/chat/components/messages/work/step-result";
import { changeName } from "@/features/chat/model/work-text";
import { TaskContext } from "@/features/chat/parts/thread-context";
import { pagePath } from "@/features/pages/model/address";
import { useShell } from "@/hooks/use-shell";

/** A command has a line of its own, and a picture stands there itself. */
type Shown = Exclude<Change, { kind: "command" }>;
const icons: Record<Exclude<Shown["kind"], "picture">, LucideIcon> = {
  browser: Monitor,
  connected: Plug,
  mac: Laptop,
  page: FilePen,
  issue: CircleDot,
  project: Box,
  customer: Handshake,
  salesSettings: Handshake,
  salesImport: Upload,
  label: Tag,
  trash: Trash2,
  routine: Clock,
  suggestion: Clock,
  thread: MessageSquareShare,
  organized: MessageSquareDot,
  note: NotebookPen,
  file: Paperclip,
  file_failed: Paperclip,
};

/** What an agent changed. Most of it opens to what the agent got as an answer. */
export function ChangeLine({ change, position }: { change: Shown; position: number }) {
  const { workspace } = useShell();
  switch (change.kind) {
    case "picture":
      return <SentFiles files={[change.file]} isMine={false} />;
    case "note":
      return <NoteLine change={change} />;
    case "organized":
    case "file":
    case "file_failed":
      return (
        <PlainLine icon={icons[change.kind]} label={changeName(change, null, workspace.name)} />
      );
    default:
      return (
        <Opens
          icon={
            change.kind === "trash" && change.did === "restored"
              ? ArchiveRestore
              : icons[change.kind]
          }
          label={changeName(change, null, workspace.name)}
        >
          <ChangedLink change={change} />
          <StepResult
            position={position}
            place={0}
            status={change.kind === "connected" ? change.status : undefined}
            isOutput={change.kind === "browser" || change.kind === "mac"}
          />
        </Opens>
      );
  }
}

/** The way to what was changed, if it has a place of its own. */
function ChangedLink({ change }: { change: Shown }) {
  const { workspace } = useShell();
  switch (change.kind) {
    case "page":
      return change.page ? (
        <OpenLink to={pagePath(workspace.id, change.page.id)}>Open {change.page.title}</OpenLink>
      ) : null;
    case "issue":
      return change.issue ? <IssueLink {...change.issue} /> : null;
    case "project":
      return change.project ? <ProjectLink {...change.project} /> : null;
    case "customer":
      return change.customer ? <CustomerLink {...change.customer} /> : null;
    case "salesImport":
      return change.importId ? <ImportLink importId={change.importId} /> : null;
    case "trash":
      return change.item ? <ItemLink item={change.item} /> : null;
    case "thread":
      return change.thread ? <ThreadLink {...change.thread} /> : null;
    default:
      return null;
  }
}

/** A thread never shows what a note says, only the way to it for its person. */
function NoteLine({ change }: { change: Extract<Change, { kind: "note" }> }) {
  const { me, workspace } = useShell();
  const conversation = use(TaskContext)?.conversation;
  const isYours = change.about === me.user.id;
  const name = isYours ? null : (conversation?.names[change.about] ?? "someone");
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <PlainLine icon={icons.note} label={changeName(change, name, workspace.name)} />
      {isYours && conversation ? (
        <Link to={agentNotePath(workspace.id, conversation.agent.id)} className={link}>
          Open the note
        </Link>
      ) : null}
    </div>
  );
}
