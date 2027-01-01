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

/** What an agent changed. A thread never shows what a note says, only the way to it for its person. */
export function ChangeLine({
  change,
  position,
}: {
  change: Exclude<Change, { kind: "command" }>;
  position: number;
}) {
  const { me, workspace } = useShell();
  const conversation = use(TaskContext)?.conversation;
  if (change.kind === "picture") {
    return <SentFiles files={[change.file]} isMine={false} />;
  }
  if (change.kind === "browser") {
    return (
      <Opens icon={Monitor} label={change.title}>
        <StepResult position={position} place={0} isOutput />
      </Opens>
    );
  }
  if (change.kind === "connected") {
    return (
      <Opens icon={Plug} label={changeName(change, null, workspace.name)}>
        <StepResult position={position} place={0} status={change.status} />
      </Opens>
    );
  }
  if (change.kind === "mac") {
    return (
      <Opens icon={Laptop} label={changeName(change, null, workspace.name)}>
        <StepResult position={position} place={0} isOutput />
      </Opens>
    );
  }
  if (change.kind === "page") {
    return (
      <Opens icon={FilePen} label={changeName(change, null, workspace.name)}>
        {change.page ? (
          <OpenLink to={pagePath(workspace.id, change.page.id)}>Open {change.page.title}</OpenLink>
        ) : null}
        <StepResult position={position} place={0} />
      </Opens>
    );
  }
  if (change.kind === "issue") {
    return (
      <Opens icon={CircleDot} label={change.text}>
        {change.issue ? <IssueLink {...change.issue} /> : null}
        <StepResult position={position} place={0} />
      </Opens>
    );
  }
  if (change.kind === "project") {
    return (
      <Opens icon={Box} label={change.text}>
        {change.project ? <ProjectLink {...change.project} /> : null}
        <StepResult position={position} place={0} />
      </Opens>
    );
  }
  if (change.kind === "customer") {
    return (
      <Opens icon={Handshake} label={change.text}>
        {change.customer ? <CustomerLink {...change.customer} /> : null}
        <StepResult position={position} place={0} />
      </Opens>
    );
  }
  if (change.kind === "salesImport") {
    return (
      <Opens icon={Upload} label={change.text}>
        {change.importId ? <ImportLink importId={change.importId} /> : null}
        <StepResult position={position} place={0} />
      </Opens>
    );
  }
  if (change.kind === "salesSettings") {
    return (
      <Opens icon={Handshake} label={change.text}>
        <StepResult position={position} place={0} />
      </Opens>
    );
  }
  if (change.kind === "trash") {
    return (
      <Opens icon={change.did === "trashed" ? Trash2 : ArchiveRestore} label={change.text}>
        {change.item ? <ItemLink item={change.item} /> : null}
        <StepResult position={position} place={0} />
      </Opens>
    );
  }
  if (change.kind === "routine" || change.kind === "suggestion") {
    return (
      <Opens icon={Clock} label={change.text}>
        <StepResult position={position} place={0} />
      </Opens>
    );
  }
  if (change.kind === "label") {
    return (
      <Opens icon={Tag} label={change.text}>
        <StepResult position={position} place={0} />
      </Opens>
    );
  }
  if (change.kind === "thread") {
    return (
      <Opens icon={MessageSquareShare} label={changeName(change, null, workspace.name)}>
        {change.thread ? <ThreadLink {...change.thread} /> : null}
        <StepResult position={position} place={0} />
      </Opens>
    );
  }
  if (change.kind === "organized") {
    return <PlainLine icon={MessageSquareDot} label={change.text} />;
  }
  if (change.kind === "file" || change.kind === "file_failed") {
    return <PlainLine icon={Paperclip} label={changeName(change, null, workspace.name)} />;
  }
  const isYours = change.about === me.user.id;
  const name = isYours ? null : (conversation?.names[change.about] ?? "someone");
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <PlainLine icon={NotebookPen} label={changeName(change, name, workspace.name)} />
      {isYours && conversation ? (
        <Link to={agentNotePath(workspace.id, conversation.agent.id)} className={link}>
          Open the note
        </Link>
      ) : null}
    </div>
  );
}
