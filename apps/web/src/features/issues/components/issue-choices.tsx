import type { Label, ProjectChoice } from "@company/shared";
import { Building2 } from "lucide-react";
import { CustomerPicker, useCustomer } from "@/features/customers/parts/company-picker";
import { DealPicker } from "@/features/deals/parts/deal-picker";
import type { stillThere } from "@/features/issues/model/new-issue";
import type { IssueStart } from "@/features/issues/model/start";
import { DuePicker, PriorityPicker, StatusPicker } from "@/features/issues/parts/pickers";
import { LabelPicker } from "@/features/labels/parts/label-picker";
import { AssigneePicker } from "@/features/people/parts/person-picker";
import { MilestonePicker, ProjectPicker } from "@/features/projects/parts/place-pickers";

type Given = NonNullable<ReturnType<typeof stillThere>["given"]>;

/** What someone chooses for a new issue beside its text. */
export function IssueChoices({
  values,
  given,
  labels,
  projects,
  isDisabled,
  onChoose,
}: {
  values: IssueStart;
  given: Given | null;
  labels: Array<Label>;
  projects: Array<ProjectChoice>;
  isDisabled: boolean;
  onChoose: (next: Partial<IssueStart>) => void;
}) {
  const { assignment, companyId } = values;
  return (
    <fieldset disabled={isDisabled} className="flex min-w-0 flex-wrap gap-2">
      <StatusPicker
        value={values.status}
        onChange={(status) => {
          onChoose({ status });
        }}
      />
      <PriorityPicker
        value={values.priority}
        onChange={(priority) => {
          onChoose({ priority });
        }}
      />
      <AssigneePicker
        value={values.assigneeId}
        onChange={(assigneeId) => {
          onChoose({ assigneeId });
        }}
      />
      <DuePicker
        value={values.dueOn}
        onChange={(dueOn) => {
          onChoose({ dueOn });
        }}
      />
      <LabelPicker
        labels={labels}
        value={values.labelIds}
        onChange={(labelIds) => {
          onChoose({ labelIds });
        }}
      />
      <ProjectPicker
        projects={projects}
        value={assignment}
        onChange={(next) => {
          onChoose({ assignment: next });
        }}
      />
      {assignment ? (
        <MilestonePicker
          projects={projects}
          value={assignment}
          onChange={(next) => {
            onChoose({ assignment: next });
          }}
        />
      ) : null}
      <DealPicker
        value={values.dealId}
        companyId={given?.companyId ?? companyId}
        onChange={(dealId) => {
          onChoose({ dealId });
        }}
      />
      {given ? (
        <GivenCustomer given={given} />
      ) : (
        <CustomerPicker
          value={companyId}
          onChange={(next) => {
            onChoose({ companyId: next });
          }}
        />
      )}
    </fieldset>
  );
}

function GivenCustomer({ given: { by, companyId } }: { given: Given }) {
  const { company } = useCustomer(companyId);
  return (
    <span
      title={`The customer of its ${by}`}
      className="flex h-7 min-w-0 items-center gap-1.5 px-2.5 text-sm text-muted-foreground"
    >
      <Building2 aria-hidden className="size-4 shrink-0" />
      <span className="truncate">{company?.name}</span>
    </span>
  );
}
