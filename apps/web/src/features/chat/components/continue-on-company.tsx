import type { CompanyInput, Conversation, PickedModel } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Server } from "lucide-react";
import { useState } from "react";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useContinueOnCompany } from "@/features/chat/api/mutations";
import { modelChoicesQuery } from "@/features/models/api/queries";
import { endpointsOf } from "@/features/models/model/sources";
import { ModelPicker } from "@/features/models/parts/model-picker";
import { NoModels } from "@/features/models/parts/no-models";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

/** What the person saw when they chose to go on without their device. It may go on by itself since. */
export type Interrupted = Pick<CompanyInput, "runId" | "claim"> & { device: string };

export function CompanyButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" variant="outline" onClick={onClick}>
      <Server aria-hidden data-icon="inline-start" />
      Continue on company server
    </Button>
  );
}

/** Nothing is chosen in advance, because from here on the workspace pays. */
export function ContinueOnCompany({
  conversation: { id: conversationId, requests },
  interrupted: { device, ...interrupted },
  request,
  onClose,
}: {
  conversation: Conversation;
  interrupted: Interrupted;
  /** The words that it still works on. */
  request: string | undefined;
  onClose: () => void;
}) {
  const { workspace } = useShell();
  const choices = useQuery(modelChoicesQuery(workspace.id));
  const [model, setModel] = useState<PickedModel | null>(null);
  const go = useContinueOnCompany(workspace.id, conversationId, {
    onContinued: onClose,
    onModelRemoved: () => {
      setModel(null);
    },
  });
  const sources = choices.data && endpointsOf(choices.data);
  const closing = requests.filter(({ mac, state }) => mac !== null && state === "open");
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="max-h-svh overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Continue on company server</DialogTitle>
          <DialogDescription>
            This thread stays Only me. The workspace pays. The cost isn’t known yet. The model can
            read this thread, including saved work on {device}. It can’t access {device}.
          </DialogDescription>
        </DialogHeader>
        {request ? (
          <div className="grid gap-1 text-sm">
            <p className="font-medium">It goes on with</p>
            <div className="rounded-lg bg-muted px-3 py-2">
              <p className="line-clamp-4 wrap-anywhere whitespace-pre-wrap">{request}</p>
            </div>
          </div>
        ) : null}
        {closing.length > 0 ? (
          <div className="grid gap-1 text-sm">
            <p className="font-medium">
              {closing.length === 1 ? "This request closes" : "These requests close"}
            </p>
            <ul className="grid list-disc gap-1 pl-4 wrap-anywhere text-muted-foreground">
              {closing.map((card) => (
                <li key={card.id}>{card.title}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {sources && sources.length > 0 ? (
          <ModelPicker
            sources={sources}
            preferred={choices.data.default}
            value={model}
            isField
            onOpen={() => void choices.refetch()}
            onChange={(next) => {
              setModel(next);
              // It was about the one before.
              if (go.isError) {
                go.reset();
              }
            }}
          />
        ) : null}
        {sources?.length === 0 ? (
          <p className="text-sm">
            <NoModels />
          </p>
        ) : null}
        {(go.error ?? choices.error) ? (
          <ErrorText>
            {codeOf(go.error) === "changed_elsewhere"
              ? "The thread went on meanwhile. Close this to see where it stands."
              : explain(go.error ?? choices.error)}
          </ErrorText>
        ) : null}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <PendingButton
            icon={Server}
            pending={go.isPending}
            disabled={!model}
            onClick={() => {
              if (model) {
                go.mutate({ ...interrupted, model });
              }
            }}
          >
            Continue on company server
          </PendingButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
