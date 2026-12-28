import type { Assignment, ChangeIssueInput, Issue } from "@company/shared";
import { ArrowUpRight } from "lucide-react";
import type { ComponentProps } from "react";
import { LinkButton } from "@/components/buttons";
import { ParentPicker } from "@/components/issues/issue-picker";
import { LabelPicker } from "@/components/issues/labels";
import {
  AssigneePicker,
  DuePicker,
  MilestonePicker,
  PriorityPicker,
  ProjectPicker,
  StatusPicker,
} from "@/components/issues/pickers";
import { PropertyRow } from "@/components/property-row";
import { useIssueEdit } from "@/hooks/use-issue-edit";
import { useShell } from "@/hooks/use-shell";
import { projectPath } from "@/lib/projects";

/** What is known about an issue beside its text. Each choice applies at once. */
export function Properties({ issue }: { issue: Issue }) {
  const { workspace } = useShell();
  const { assignee } = issue;
  const project = issue.projects.find(({ id }) => id === issue.assignment?.projectId);
  return (
    <section aria-label="Properties" className="grid content-start gap-1">
      <Property
        label="Status"
        issue={issue}
        value={issue.status}
        change={(from, to) => ({ property: "status", from, to })}
      >
        {(props) => <StatusPicker {...props} />}
      </Property>
      <Property
        label="Priority"
        issue={issue}
        value={issue.priority}
        change={(from, to) => ({ property: "priority", from, to })}
      >
        {(props) => <PriorityPicker {...props} />}
      </Property>
      <Property
        label="Assignee"
        issue={issue}
        value={assignee?.userId ?? null}
        change={(from, to) => ({ property: "assignee", from, to })}
      >
        {(props) => <AssigneePicker {...props} former={assignee} />}
      </Property>
      <Property
        label="Due"
        issue={issue}
        value={issue.dueOn}
        change={(from, to) => ({ property: "due", from, to })}
      >
        {(props) => <DuePicker {...props} />}
      </Property>
      <Property
        label="Labels"
        issue={issue}
        value={issue.labelIds}
        change={(from, to) => ({
          property: "label",
          from: from.find((id) => !to.includes(id)) ?? null,
          to: to.find((id) => !from.includes(id)) ?? null,
        })}
      >
        {(props) => <LabelPicker {...props} labels={issue.labels} />}
      </Property>
      <Property
        label="Project"
        issue={issue}
        value={issue.assignment}
        change={(from, to) => ({ property: "project", from, to })}
      >
        {(props) => (
          <>
            <ProjectPicker {...props} projects={issue.projects} />
            {project ? (
              <LinkButton
                icon={ArrowUpRight}
                variant="ghost"
                size="icon-sm"
                title={`Open ${project.name}`}
                to={projectPath(workspace.id, project.id)}
              >
                <span className="sr-only">Open {project.name}</span>
              </LinkButton>
            ) : null}
          </>
        )}
      </Property>
      {issue.assignment ? (
        <Property<Assignment>
          label="Milestone"
          issue={issue}
          value={issue.assignment}
          change={(from, to) => ({ property: "project", from, to })}
        >
          {(props) => <MilestonePicker {...props} projects={issue.projects} />}
        </Property>
      ) : null}
      <Property
        label="Parent"
        issue={issue}
        value={issue.parent}
        change={(from, to) => ({ property: "parent", from, to })}
      >
        {(props) => <ParentPicker {...props} issue={issue} />}
      </Property>
    </section>
  );
}

function Property<Value>({
  issue,
  ...row
}: Omit<ComponentProps<typeof PropertyRow<Value, ChangeIssueInput>>, "edit"> & { issue: Issue }) {
  return <PropertyRow {...row} edit={useIssueEdit(issue)} />;
}
