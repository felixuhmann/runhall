import type { CustomerKind, CustomerName, MergePreview } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, Merge } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText, Loaded } from "@/components/common/feedback";
import { CancelButton } from "@/components/common/form-dialog";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { useMergeCustomers } from "@/features/customers/api/mutations";
import { mergeQuery } from "@/features/customers/api/queries";
import { customerPath } from "@/features/customers/model/address";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { ComparedProperties, WhatMoves } from "./compare.tsx";

export function MergeForm({
  kind,
  two: [one, another],
  onSaving,
  onClose,
}: {
  kind: CustomerKind;
  two: [CustomerName, CustomerName];
  onSaving: (isSaving: boolean) => void;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const [isSwapped, setIsSwapped] = useState(false);
  /** The properties for which the value of the other one counts. */
  const [take, setTake] = useState<Array<string>>([]);
  const [stays, other] = isSwapped ? [another, one] : [one, another];
  const query = useQuery(mergeQuery(workspace.id, { kind, id: stays.id }, other.id));
  const merge = useMergeCustomers(workspace.id, kind, stays.id, other.id);
  const change = (next: Array<string>) => {
    setTake(next);
    merge.reset();
  };
  const save = ({ state, properties }: MergePreview) => {
    onSaving(true);
    const taken = properties.flatMap(({ key }) => (take.includes(key) ? [key] : []));
    merge.mutate(
      { state, take: taken },
      {
        onSuccess: (made) => {
          toast.success(`${other.name} is part of ${made.name} now.`);
          onClose();
          void navigate(customerPath(workspace.id, { kind, id: made.id }), { replace: true });
        },
        onSettled: () => {
          onSaving(false);
        },
      },
    );
  };
  return (
    <Loaded query={query}>
      {(preview) => (
        <>
          <fieldset disabled={merge.isPending} className="grid gap-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <p className="min-w-0 flex-1 basis-48">
                <span className="font-medium">{preview.stays.name}</span> stays.{" "}
                <span className="font-medium">{preview.other.name}</span> becomes part of it.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setIsSwapped(!isSwapped);
                  change([]);
                }}
              >
                <ArrowLeftRight aria-hidden data-icon="inline-start" />
                Swap
              </Button>
            </div>
            <ComparedProperties preview={preview} take={take} onChange={change} />
            <WhatMoves preview={preview} />
          </fieldset>
          {merge.error ? (
            <ErrorText>
              {codeOf(merge.error) === "changed_elsewhere"
                ? "Someone changed one of the two just now. Look at them again, then merge."
                : explain(merge.error)}
            </ErrorText>
          ) : null}
          <DialogFooter>
            <CancelButton isSaving={merge.isPending} />
            <PendingButton
              icon={Merge}
              variant="destructive"
              pending={merge.isPending}
              onClick={() => {
                save(preview);
              }}
            >
              Merge
            </PendingButton>
          </DialogFooter>
        </>
      )}
    </Loaded>
  );
}
