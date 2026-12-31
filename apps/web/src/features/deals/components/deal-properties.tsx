import type { ChangeDealInput, Deal } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { DayPicker } from "@/components/common/picker";
import { Fact, PropertyRow } from "@/components/common/property-row";
import { CompanyProperty } from "@/features/customers/parts/company-picker";
import { ContactPicker } from "@/features/customers/parts/contact-picker";
import { LastContactFact } from "@/features/customers/parts/last-contact";
import { dealsQuery } from "@/features/deals/api/queries";
import { Renewals } from "@/features/deals/components/closing";
import { useDealEdit } from "@/features/deals/hooks/use-deal-edit";
import { StageIcon } from "@/features/deals/parts/icons";
import { StagePicker } from "@/features/deals/parts/stage-picker";
import { labelsQuery } from "@/features/labels/api/queries";
import { LabelPicker } from "@/features/labels/parts/label-picker";
import { OwnerPicker } from "@/features/people/parts/person-picker";
import { OpenProject } from "@/features/projects/parts/open-project";
import { rowOf } from "@/features/sales-fields/parts/fields";
import { useFields } from "@/features/sales-fields/parts/use-fields";
import { useShell } from "@/hooks/use-shell";
import { AmountPicker } from "./amount-picker.tsx";
import { DealProjectPicker } from "./deal-project-picker.tsx";
import { SourcePicker } from "./source-picker.tsx";

/** Each choice applies at once. */
export function DealProperties({ deal }: { deal: Deal }) {
  const { workspace } = useShell();
  const { data } = useQuery(dealsQuery(workspace.id));
  const { data: known = [] } = useQuery(labelsQuery(workspace.id));
  // One that somebody just made can come with the deal before the list has it.
  const labels = [
    ...known,
    ...deal.labels.filter(({ id }) => !known.some((label) => label.id === id)),
  ];
  const { fields } = useFields("deal");
  const { stage, company, owner, once, monthly, closesOn, source, sentBy, project } = deal;
  const isOpen = deal.state === "open";
  return (
    <section aria-label="Properties" className="grid content-start gap-1">
      {isOpen ? (
        <Row
          label="Stage"
          deal={deal}
          value={stage.id}
          change={(from, to) => ({ property: "stage", from, to })}
        >
          {(props) => <StagePicker {...props} stages={data?.stages ?? [stage]} />}
        </Row>
      ) : (
        <Fact label="Stage">
          <span className="flex min-h-7 min-w-0 items-center gap-1.5 px-2.5 text-muted-foreground">
            <StageIcon stages={data?.stages ?? [stage]} id={stage.id} />
            <span className="truncate">{stage.name}</span>
          </span>
        </Fact>
      )}
      <CompanyProperty label="Customer" company={company} isRequired>
        {(picker) => (
          <Row
            label="Customer"
            deal={deal}
            value={company.id}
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
      {isOpen ? (
        <Row
          label="Closes"
          deal={deal}
          value={closesOn}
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
      <Renewals deal={deal} />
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
      <Row
        label="Labels"
        deal={deal}
        value={deal.labels.map(({ id }) => id)}
        change={(from, to) => {
          const added = to.find((id) => !from.includes(id));
          const removed = from.find((id) => !to.includes(id));
          return {
            property: "label",
            labelId: added ?? removed ?? "",
            isOn: added !== undefined,
          };
        }}
      >
        {(props) => <LabelPicker {...props} labels={labels} />}
      </Row>
      <LastContactFact last={deal.lastContact} />
      {fields.map((field) => (
        <Row key={field.id} deal={deal} {...rowOf(field, deal.fields)} />
      ))}
    </section>
  );
}

function Row<Value>({
  deal,
  ...row
}: Omit<ComponentProps<typeof PropertyRow<Value, ChangeDealInput>>, "edit"> & { deal: Deal }) {
  return <PropertyRow {...row} edit={useDealEdit(deal)} />;
}
