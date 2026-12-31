import { endpoints, modelInput } from "@company/shared";
import type { ModelConnection } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ErrorText } from "@/components/common/feedback";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { offeredQuery } from "@/features/models/api/queries";
import { explainModel } from "@/features/models/model/wording";
import { ModelIcon } from "@/features/models/parts/model-icon";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
import { explain } from "@/lib/api/explain";
import { useChange } from "@/lib/api/use-change";

/** Picks a model from what the endpoint lists, or takes any name that is typed. */
export function AddModelDialog({
  connection,
  onClose,
}: {
  connection: ModelConnection;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add model</DialogTitle>
          <DialogDescription>
            Choose what {connection.name} offers. The model is tested before it is added.
          </DialogDescription>
        </DialogHeader>
        <OfferedModels connection={connection} onAdded={onClose} />
      </DialogContent>
    </Dialog>
  );
}

function OfferedModels({
  connection: { id: connectionId, models },
  onAdded,
}: {
  connection: ModelConnection;
  onAdded: () => void;
}) {
  const { workspace } = useShell();
  const target = { workspaceId: workspace.id, connectionId };
  const [text, setText] = useState("");
  const offered = useQuery(offeredQuery(workspace.id, connectionId));
  const add = useChange(workspace.id, (name: string) => call(endpoints.addModel, target, { name }));
  const choose = (name: string) => () => {
    if (add.isPending) {
      return;
    }
    add.mutate(name, {
      onSuccess: (result) => {
        if (result.saved) {
          toast.success(`${name} passed its test and is added.`);
          onAdded();
        }
      },
    });
  };

  const list = offered.data ?? [];
  const words = text.toLowerCase().split(/\s+/u);
  const found = list.filter(({ name, title }) => {
    const label = `${title ?? ""} ${name}`.toLowerCase();
    return words.every((word) => label.includes(word));
  });
  const typed = modelInput.safeParse({ name: text }).data?.name;
  const isNew = typed !== undefined && !list.some(({ name }) => name === typed);
  const testing = add.isPending ? add.variables : null;
  const icon = (name: string) =>
    testing === name ? <Spinner aria-hidden /> : <ModelIcon name={name} />;
  return (
    <div className="grid min-w-0 gap-3">
      <Command shouldFilter={false} label="Models">
        <CommandInput
          autoFocus
          value={text}
          onValueChange={setText}
          maxLength={200}
          placeholder={list.length > 0 ? "Search models…" : "Type the name of a model…"}
        />
        <CommandList>
          <CommandEmpty>
            {offered.isPending ? (
              <Spinner className="mx-auto" aria-label="Loading models" />
            ) : offered.error ? (
              explain(offered.error)
            ) : (
              "This endpoint lists no models. Type the name of one."
            )}
          </CommandEmpty>
          {found.map(({ name, title }) => {
            const isAdded = models.some((model) => model.name === name);
            return (
              <CommandItem
                key={name}
                value={name}
                data-checked={isAdded}
                disabled={isAdded || (testing !== null && testing !== name)}
                onSelect={choose(name)}
              >
                {icon(name)}
                <span className="grid min-w-0">
                  <span className="truncate">{title ?? name}</span>
                  {title ? (
                    <span className="truncate text-xs text-muted-foreground">{name}</span>
                  ) : null}
                </span>
              </CommandItem>
            );
          })}
          {isNew ? (
            <CommandItem
              value={"new:" + typed}
              disabled={testing !== null && testing !== typed}
              onSelect={choose(typed)}
            >
              {testing === typed ? <Spinner aria-hidden /> : <Plus aria-hidden />}
              <span className="min-w-0 truncate">Add “{typed}”</span>
            </CommandItem>
          ) : null}
        </CommandList>
      </Command>
      <p role="status" className="text-sm text-muted-foreground empty:hidden">
        {testing === null ? null : `Testing ${testing}. This can take a minute.`}
      </p>
      {add.error ? <ErrorText>{explain(add.error)}</ErrorText> : null}
      {add.data?.saved === false ? <ErrorText>{explainModel(add.data.failure)}</ErrorText> : null}
    </div>
  );
}
