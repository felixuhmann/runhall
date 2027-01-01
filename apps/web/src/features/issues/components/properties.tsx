import { givenCustomerOf, issueKey } from "@company/shared";
import type { Assignment, ChangeIssueInput, Issue } from "@company/shared";
import { ArrowUpRight, Building2 } from "lucide-react";
import type { ComponentProps } from "react";
import { toast } from "sonner";
import { IconLink } from "@/components/common/icon-button";
import { Fact, PropertyRow } from "@/components/common/property-row";
import type { SaveText } from "@/features/comments/parts/comment-box";
import { CustomerPicker } from "@/features/customers/parts/company-picker";
import { OpenCompany } from "@/features/customers/parts/open-company";
import { DealPicker } from "@/features/deals/parts/deal-picker";
import { OpenDeal } from "@/features/deals/parts/open-deal";
import { AgentPicker } from "@/features/issues/components/agent-picker";
import { ParentPicker } from "@/features/issues/components/parent-picker";
import { useIssueEdit } from "@/features/issues/hooks/use-issue-edit";
import { placesOf } from "@/features/issues/model/arrangement";
import { DuePicker, PriorityPicker, StatusPicker } from "@/features/issues/parts/pickers";
import { LabelPicker } from "@/features/labels/parts/label-picker";
import { AssigneePicker } from "@/features/people/parts/person-picker";
import { projectPath } from "@/features/projects/model/address";
import { MilestonePicker, ProjectPicker } from "@/features/projects/parts/place-pickers";
import { useShell } from "@/hooks/use-shell";

/** What is known about an issue beside its text. Each choice applies at once. */
export function Properties({ issue, saveText }: { issue: Issue; saveText: SaveText }) {
  const { assignee } = issue;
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
      <AgentProperty issue={issue} saveText={saveText} />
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
      <ProjectProperty issue={issue} />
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
        label="Deal"
        issue={issue}
        value={issue.dealId}
        change={(from, to) => ({ property: "deal", from, to })}
      >
        {(props) => (
          <>
            <DealPicker {...props} known={issue.deal} companyId={issue.customer?.id ?? null} />
            {issue.deal ? <OpenDeal deal={issue.deal} /> : null}
          </>
        )}
      </Property>
      <CustomerProperty issue={issue} />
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

function AgentProperty({ issue, saveText }: { issue: Issue; saveText: SaveText }) {
  const { workspace } = useShell();
  /** An agent reads the issue at once, so what someone just wrote has to be there. */
  const saveBefore = async (choose: () => void) => {
    if (!saveText || (await saveText())) {
      choose();
    } else {
      const key = issueKey(workspace.issuePrefix, issue.number);
      toast.error(`The text of ${key} is not saved, so the agent did not start.`);
    }
  };
  return (
    <Property
      label="Agent"
      issue={issue}
      value={issue.agentId}
      change={(from, to) => ({ property: "agent", from, to })}
    >
      {({ onChange, ...props }) => (
        <AgentPicker
          {...props}
          current={issue.agent}
          responsible={issue.assignee?.name}
          onChange={(to, from) => {
            const choose = () => {
              onChange(to, from);
            };
            if (to === null) {
              choose();
            } else {
              void saveBefore(choose);
            }
          }}
        />
      )}
    </Property>
  );
}

function ProjectProperty({ issue }: { issue: Issue }) {
  const { workspace } = useShell();
  const project = issue.projects.find(({ id }) => id === issue.assignment?.projectId);
  return (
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
            <IconLink
              icon={ArrowUpRight}
              label={`Open ${project.name}`}
              to={projectPath(workspace.id, { kind: "project", id: project.id })}
            />
          ) : null}
        </>
      )}
    </Property>
  );
}

/** Someone can only choose it where the project or the deal does not give it. */
function CustomerProperty({ issue }: { issue: Issue }) {
  const given = givenCustomerOf(issue, placesOf(issue));
  return given && issue.customer ? (
    <Fact label="Customer">
      <span className="flex min-w-0 items-center">
        <span
          title={`The customer of its ${given.by}`}
          className="flex min-w-0 items-center gap-1.5 px-2.5 leading-7"
        >
          <Building2 aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <span className="truncate">{issue.customer.name}</span>
        </span>
        <OpenCompany company={issue.customer} />
      </span>
    </Fact>
  ) : (
    <Property
      label="Customer"
      issue={issue}
      value={issue.companyId}
      change={(from, to) => ({ property: "customer", from, to })}
    >
      {(props) => (
        <>
          <CustomerPicker {...props} known={issue.customer} />
          {issue.customer ? <OpenCompany company={issue.customer} /> : null}
        </>
      )}
    </Property>
  );
}

function Property<Value>({
  issue,
  ...row
}: Omit<ComponentProps<typeof PropertyRow<Value, ChangeIssueInput>>, "edit"> & { issue: Issue }) {
  return <PropertyRow {...row} edit={useIssueEdit(issue)} />;
}
