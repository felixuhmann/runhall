import { CreateForm } from "@/components/common/create-form";
import { ErrorText } from "@/components/common/feedback";
import { FormDialog } from "@/components/common/form-dialog";
import { FormField } from "@/components/common/form-field";
import { TextField } from "@/components/common/text-field";
import { DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useNewDeal } from "@/features/deals/hooks/use-new-deal";
import type { NewDeal } from "@/features/deals/hooks/use-new-deal";
import { explain } from "@/lib/api/explain";
import { NewDealProperties } from "./new-deal-properties.tsx";

export const NewDealDialog = (props: NewDeal) => (
  <FormDialog onClose={props.onClose} className="sm:max-w-2xl">
    <DialogHeader>
      <DialogTitle>New deal</DialogTitle>
      <DialogDescription>
        Something you may sell to a customer. Everyone in the workspace can see and change it.
      </DialogDescription>
    </DialogHeader>
    <NewDealFields {...props} />
  </FormDialog>
);

function NewDealFields(props: NewDeal) {
  const form = useNewDeal(props);
  const { create, text, write, companyError } = form;
  return (
    <CreateForm create={create} draft={form.draft} onSubmit={form.submit}>
      <TextField
        label="Name"
        hint="What you sell, such as Customer portal."
        error={create.problem.name}
        value={text.name}
        readOnly={create.isPending}
        onText={(name) => {
          write({ name });
        }}
      />
      <FormField label="Description" hint="Optional. You can format it with Markdown.">
        {(control) => (
          <Textarea
            {...control}
            value={text.description}
            readOnly={create.isPending}
            className="max-h-96 min-h-24"
            onChange={({ target }) => {
              write({ description: target.value });
            }}
          />
        )}
      </FormField>
      <NewDealProperties form={form} />
      {companyError ? <ErrorText>{explain(companyError)}</ErrorText> : null}
    </CreateForm>
  );
}
