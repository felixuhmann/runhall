import type { ChangeDealInput, Deal } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { LabelPicker } from "@/components/issues/labels";
import { DayPicker } from "@/components/issues/pickers";
import { PropertyRow } from "@/components/property-row";
import { rowOf } from "@/components/sales/fields";
import { LastContactFact } from "@/components/sales/last-contact";
import {
  AmountPicker,
  CompanyProperty,
  ContactPicker,
  OwnerPicker,
  SourcePicker,
  StagePicker,
} from "@/components/sales/pickers";
import { useDealEdit } from "@/hooks/use-deal-edit";
import { useFields } from "@/hooks/use-fields";
import { useShell } from "@/hooks/use-shell";
import { dealsQuery, labelsQuery } from "@/lib/queries";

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
  const { stage, company, owner, once, monthly, closesOn, source, sentBy } = deal;
  return (
    <section aria-label="Properties" className="grid content-start gap-1">
      <Row
        label="Stage"
        deal={deal}
        value={stage.id}
        change={(from, to) => ({ property: "stage", from, to })}
      >
        {(props) => <StagePicker {...props} stages={data?.stages ?? [stage]} />}
      </Row>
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
      <Row
        label="Closes"
        deal={deal}
        value={closesOn}
        change={(from, to) => ({ property: "closesOn", from, to })}
      >
        {(props) => <DayPicker {...props} label="Closing" />}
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
