import { endpoints } from "@company/shared";
import type { CompanyInput, Conversation, PickedModel } from "@company/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { conversationQuery } from "@/features/chat/api/queries";
import { mergeResponse } from "@/features/chat/model/conversations";
import { modelChoicesQuery } from "@/features/models/api/queries";
import { endpointsOf, ModelPicker } from "@/features/models/parts/model-picker";
import { NoModels } from "@/features/models/parts/no-models";
import { useShell } from "@/hooks/use-shell";
import { call } from "@/lib/api/call";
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
  const client = useQueryClient();
  const choices = useQuery(modelChoicesQuery(workspace.id));
  const [model, setModel] = useState<PickedModel | null>(null);
  // The same for every try, so that trying again does it once.
  const [id, setId] = useState(() => crypto.randomUUID());
  const { queryKey } = conversationQuery(workspace.id, conversationId);
  const go = useMutation({
    mutationFn: (picked: PickedModel) =>
      call(
        endpoints.continueOnCompany,
        { workspaceId: workspace.id, conversationId },
        { id, ...interrupted, model: picked },
      ),
    onSuccess: (update) => {
      client.setQueryData(queryKey, (saved) => mergeResponse(saved, update));
      onClose();
    },
    onError: async (error) => {
      if (codeOf(error) === "already_created") {
        setId(crypto.randomUUID());
      }
      if (codeOf(error) === "model_removed") {
        setModel(null);
      }
      await Promise.all([client.invalidateQueries({ queryKey }), choices.refetch()]);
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
        {!sources ? null : sources.length > 0 ? (
          <ModelPicker
            sources={sources}
            preferred={choices.data.default}
            value={model}
            isField
            onOpen={() => void choices.refetch()}
            onChange={setModel}
          />
        ) : (
          <p className="text-sm">
            <NoModels />
          </p>
        )}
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
                go.mutate(model);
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
