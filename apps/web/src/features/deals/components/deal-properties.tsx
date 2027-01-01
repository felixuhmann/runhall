import type { ChangeDealInput, Deal, DealStage } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { DayPicker } from "@/components/common/picker";
import { Fact, PropertyRow } from "@/components/common/property-row";
import { CompanyProperty } from "@/features/customers/parts/company-picker";
import { ContactPicker } from "@/features/customers/parts/contact-picker";
import { LastContactFact } from "@/features/customers/parts/last-contact";
import { dealsQuery } from "@/features/deals/api/queries";
import { useDealEdit } from "@/features/deals/hooks/use-deal-edit";
import { StageIcon } from "@/features/deals/parts/icons";
import { SourcePicker } from "@/features/deals/parts/source-picker";
import { StagePicker } from "@/features/deals/parts/stage-picker";
import { labelsQuery } from "@/features/labels/api/queries";
import { labelChange, labelsWith } from "@/features/labels/model/labels";
import { LabelPicker } from "@/features/labels/parts/label-picker";
import { OwnerPicker } from "@/features/people/parts/person-picker";
import { OpenProject } from "@/features/projects/parts/open-project";
import { rowOf } from "@/features/sales-fields/parts/fields";
import { useFields } from "@/features/sales-fields/parts/use-fields";
import { useShell } from "@/hooks/use-shell";
import { AmountPicker } from "./amount-picker.tsx";
import { DealProjectPicker } from "./deal-project-picker.tsx";
import { DealRenewals } from "./deal-renewals.tsx";

/** Each choice applies at once. */
export function DealProperties({ deal }: { deal: Deal }) {
  const { workspace } = useShell();
  const { data } = useQuery(dealsQuery(workspace.id));
  const { data: known = [] } = useQuery(labelsQuery(workspace.id));
  const labels = labelsWith(known, deal.labels);
  const { fields } = useFields("deal");
  const { company, owner, once, monthly, source, sentBy, project } = deal;
  return (
    <section aria-label="Properties" className="grid content-start gap-1">
      <Stage deal={deal} stages={data?.stages ?? [deal.stage]} />
      <Customer deal={deal} />
      <Row
        label="Once"
        deal={deal}
        value={once}
        change={(from, to) => ({ property: "once", from, to })}
      >
        {(props) => <AmountPicker {...props} label="Once" />}
      </Row>
      <Row
        label="Monthly"
        deal={deal}
        value={monthly}
        change={(from, to) => ({ property: "monthly", from, to })}
      >
        {(props) => <AmountPicker {...props} label="Monthly" />}
      </Row>
      <Days deal={deal} />
      <DealRenewals deal={deal} />
      <Row
        label="Project"
        deal={deal}
        value={project?.id ?? null}
        change={(from, to) => ({ property: "project", from, to })}
      >
        {(props) => (
          <>
            <DealProjectPicker {...props} companyId={company.id} known={project} />
            {project ? <OpenProject project={project} /> : null}
          </>
        )}
      </Row>
      <Row
        label="Owner"
        deal={deal}
        value={owner?.userId ?? null}
        change={(from, to) => ({ property: "owner", from, to })}
      >
        {(props) => <OwnerPicker {...props} former={owner} />}
      </Row>
      <Row
        label="Source"
        deal={deal}
        value={source}
        change={(from, to) => ({ property: "source", from, to })}
      >
        {(props) => <SourcePicker {...props} />}
      </Row>
      <Row
        label="Sent by"
        deal={deal}
        value={sentBy?.id ?? null}
        change={(from, to) => ({ property: "sentBy", from, to })}
      >
        {({ value: _, ...props }) => (
          <ContactPicker
            {...props}
            label="Sent by"
            none="Nobody"
            current={sentBy}
            companyId={null}
          />
        )}
      </Row>
      <Row label="Labels" deal={deal} value={deal.labels.map(({ id }) => id)} change={labelChange}>
        {(props) => <LabelPicker {...props} labels={labels} />}
      </Row>
      <LastContactFact last={deal.lastContact} />
      {fields.map((field) => (
        <Row key={field.id} deal={deal} {...rowOf(field, deal.fields)} />
      ))}
    </section>
  );
}

/** A deal that is won or lost keeps the stage that it ended in. */
const Stage = ({ deal, stages }: { deal: Deal; stages: Array<DealStage> }) =>
  deal.state === "open" ? (
    <Row
      label="Stage"
      deal={deal}
      value={deal.stage.id}
      change={(from, to) => ({ property: "stage", from, to })}
    >
      {(props) => <StagePicker {...props} stages={stages} />}
    </Row>
  ) : (
    <Fact label="Stage">
      <span className="flex min-h-7 min-w-0 items-center gap-1.5 px-2.5 text-muted-foreground">
        <StageIcon stages={stages} id={deal.stage.id} />
        <span className="truncate">{deal.stage.name}</span>
      </span>
    </Fact>
  );

/** A deal always has one, so it can be changed but not taken away. */
const Customer = ({ deal }: { deal: Deal }) => (
  <CompanyProperty label="Customer" company={deal.company} isRequired>
    {(picker) => (
      <Row
        label="Customer"
        deal={deal}
        value={deal.company.id}
        change={(from, to) => ({ property: "company", from, to })}
      >
        {({ onChange, ...props }) =>
          picker({
            ...props,
            onChange: (to, from) => {
              if (to !== null && from !== null) {
                onChange(to, from);
              }
            },
          })
        }
      </Row>
    )}
  </CompanyProperty>
);

/** When it closes, and from when to when that runs which was sold. */
const Days = ({ deal }: { deal: Deal }) => (
  <>
    {deal.state === "open" ? (
      <Row
        label="Closes"
        deal={deal}
        value={deal.closesOn}
        change={(from, to) => ({ property: "closesOn", from, to })}
      >
        {(props) => <DayPicker {...props} label="Closing" />}
      </Row>
    ) : null}
    {deal.state === "won" || deal.startsOn ? (
      <Row
        label="Starts"
        deal={deal}
        value={deal.startsOn}
        change={(from, to) => ({ property: "startsOn", from, to })}
      >
        {(props) => <DayPicker {...props} label="Start" />}
      </Row>
    ) : null}
    {deal.state === "won" || deal.endsOn ? (
      <Row
        label="Ends"
        deal={deal}
        value={deal.endsOn}
        change={(from, to) => ({ property: "endsOn", from, to })}
      >
        {(props) => <DayPicker {...props} label="End" />}
      </Row>
    ) : null}
  </>
);

function Row<Value>({
  deal,
  ...row
}: Omit<ComponentProps<typeof PropertyRow<Value, ChangeDealInput>>, "edit"> & { deal: Deal }) {
  return <PropertyRow {...row} edit={useDealEdit(deal)} />;
}
