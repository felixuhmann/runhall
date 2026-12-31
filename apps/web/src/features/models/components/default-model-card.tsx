import { can } from "@company/shared";
import type { ModelSettings } from "@company/shared";
import { toast } from "sonner";
import { FormField } from "@/components/common/form-field";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useSetDefaultModel } from "@/features/models/api/mutations";
import { ModelIcon } from "@/features/models/parts/model-icon";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

export function DefaultModelCard({
  settings: { connections, default: picked },
}: {
  settings: ModelSettings;
}) {
  const { workspace } = useShell();
  const pick = useSetDefaultModel(workspace.id);
  const options = connections.flatMap(({ id, name, models }) =>
    models.map((model) => ({
      value: `${id}/${model.name}`,
      label: `${model.name} · ${name}`,
      pick: { connectionId: id, model: model.name },
    })),
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle>Default model</CardTitle>
        <CardDescription>
          New agents start on this model, and it helps people write on pages. Every agent can have
          another one.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <FormField
          label="Default model"
          hint={picked ? undefined : "There is no default yet, so nobody gets help with writing."}
        >
          {(control) => (
            <Select
              items={options}
              value={picked ? `${picked.connectionId}/${picked.model}` : null}
              disabled={pick.isPending}
              onValueChange={(value) => {
                const option = options.find((each) => each.value === value);
                if (option) {
                  pick.mutate(option.pick, {
                    onSuccess: () => toast.success(`New agents now start on ${option.label}.`),
                    onError: (error) => toast.error(explain(error)),
                  });
                }
              }}
            >
              <SelectTrigger {...control} className="w-full min-w-0">
                {picked ? <ModelIcon name={picked.model} /> : null}
                <SelectValue placeholder="Choose a model" />
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                {options.map(({ value, label, pick: { model } }) => (
                  <SelectItem key={value} value={value}>
                    <ModelIcon name={model} />
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </FormField>
      </CardContent>
    </Card>
  );
}
