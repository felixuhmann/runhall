import type { Lookup } from "@company/shared";
import {
  Blocks,
  Box,
  ChartColumn,
  CircleDot,
  Clock,
  FileText,
  Handshake,
  History,
  MessageSquareText,
  Search,
  TextSearch,
} from "lucide-react";
import {
  CustomerLink,
  IssueLink,
  ProjectLink,
  ThreadLink,
} from "@/features/chat/components/messages/work/links";
import { OpenLink, Opens, PlainLine } from "@/features/chat/components/messages/work/opens";
import { StepResult } from "@/features/chat/components/messages/work/step-result";
import { labelOfLookup } from "@/features/chat/model/lookup-text";
import { pagePath } from "@/features/pages/model/address";
import { skillPath } from "@/features/skills/model/address";
import { useShell } from "@/hooks/use-shell";

const icons = {
  search: Search,
  read: FileText,
  step: History,
  threads: TextSearch,
  thread: MessageSquareText,
  issues: Search,
  issue: CircleDot,
  projects: Search,
  project: Box,
  customers: Search,
  customer: Handshake,
  report: ChartColumn,
  skill: Blocks,
  skills: Blocks,
  routines: Clock,
  routine: Clock,
};

/** Once its step is finished, a lookup opens to show what the model got. */
export function LookupLine({
  lookup,
  position,
  place,
}: {
  lookup: Lookup;
  position: number | undefined;
  place: number;
}) {
  const { workspace } = useShell();
  const Icon = icons[lookup.kind];
  if (position === undefined) {
    return <PlainLine icon={Icon} label={labelOfLookup(lookup)} />;
  }
  return (
    <Opens icon={Icon} label={labelOfLookup(lookup)}>
      {lookup.kind === "read" && lookup.page ? (
        <OpenLink to={pagePath(workspace.id, lookup.page.id)}>Open {lookup.page.title}</OpenLink>
      ) : null}
      {lookup.kind === "issue" && lookup.issue ? <IssueLink {...lookup.issue} /> : null}
      {lookup.kind === "project" && lookup.project ? (
        <ProjectLink kind={lookup.of} {...lookup.project} />
      ) : null}
      {lookup.kind === "customer" && lookup.customer ? (
        <CustomerLink kind={lookup.of} {...lookup.customer} />
      ) : null}
      {lookup.kind === "thread" && lookup.thread ? <ThreadLink {...lookup.thread} /> : null}
      {lookup.kind === "skill" && lookup.skill && !("server" in lookup.skill) ? (
        <OpenLink to={skillPath(workspace.id, lookup.skill.id)}>Open {lookup.skill.name}</OpenLink>
      ) : null}
      <StepResult position={position} place={place} />
    </Opens>
  );
}
