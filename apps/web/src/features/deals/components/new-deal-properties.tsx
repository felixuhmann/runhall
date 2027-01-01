import { DayPicker } from "@/components/common/picker";
import { CompanyPicker } from "@/features/customers/parts/company-picker";
import { ContactPicker } from "@/features/customers/parts/contact-picker";
import type { NewDealForm } from "@/features/deals/hooks/use-new-deal";
import { SourcePicker } from "@/features/deals/parts/source-picker";
import { StagePicker } from "@/features/deals/parts/stage-picker";
import { LabelPicker } from "@/features/labels/parts/label-picker";
import { OwnerPicker } from "@/features/people/parts/person-picker";
import { AmountPicker } from "./amount-picker.tsx";

/** What someone chooses for a new deal, in one row. */
export function NewDealProperties({ form }: { form: NewDealForm }) {
  const { chosen, choose, stage, stages, customer } = form;
  return (
    <fieldset disabled={form.isPending} className="flex min-w-0 flex-wrap gap-2">
      <CompanyPicker
        label="Customer"
        isRequired
        current={customer.company}
        onChoose={customer.choose}
        onCreate={customer.add}
      />
      {stage ? <StagePicker stages={stages} value={stage.id} onChange={form.setStageId} /> : null}
      <AmountPicker
        label="Once"
        value={chosen.once}
        onChange={(once) => {
          choose({ once });
        }}
      />
      <AmountPicker
        label="Monthly"
        value={chosen.monthly}
        onChange={(monthly) => {
          choose({ monthly });
        }}
      />
      <DayPicker
        label="Closing"
        value={chosen.closesOn}
        onChange={(closesOn) => {
          choose({ closesOn });
        }}
      />
      <OwnerPicker
        value={chosen.ownerId}
        onChange={(ownerId) => {
          choose({ ownerId });
        }}
      />
      <ContactPicker
        label="Main contact"
        none="No main contact"
        current={customer.contact}
        companyId={customer.companyId}
        onChange={customer.setContactId}
      />
      <SourcePicker
        value={chosen.source}
        onChange={(source) => {
          choose({ source });
        }}
      />
      <LabelPicker
        labels={form.labels}
        value={chosen.labelIds}
        onChange={(labelIds) => {
          choose({ labelIds });
        }}
      />
    </fieldset>
  );
}
