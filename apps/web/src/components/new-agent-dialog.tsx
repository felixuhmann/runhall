import { endpoints } from "@company/shared";
import type { Agent, AgentInput, AskModel } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { AgentForm } from "@/components/agent-form";
import { PendingButton } from "@/components/buttons";
import { startingModel } from "@/components/chat/model-picker";
import { ErrorText } from "@/components/feedback";
import { LeaveGuard } from "@/components/leave-guard";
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
import { call, codeOf } from "@/lib/api";
import { someFace } from "@/lib/faces";
import { askToLeave, formDraft } from "@/lib/leaving";
import { explain } from "@/lib/messages";
import { modelChoicesQuery, useChange } from "@/lib/queries";
import { useShell } from "@/routes/shell";

/** Closing it asks first once someone wrote something. */
export function NewAgentDialog({
  isOpen,
  onOpenChange,
  onCreated,
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onCreated: (agent: Agent) => void;
}) {
  return (
    <Dialog
      open={isOpen}
      onOpenChange={(next) => {
        askToLeave(() => {
          onOpenChange(next);
        });
      }}
    >
      <DialogContent className="max-h-svh overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New agent</DialogTitle>
          <DialogDescription>
            It knows how you want one kind of work done, and reads only the pages you can read. Only
            you can use it until you share it. The owner and admins can see and change it.
          </DialogDescription>
        </DialogHeader>
        <NewAgentForm onCreated={onCreated} />
      </DialogContent>
    </Dialog>
  );
}

function NewAgentForm({ onCreated }: { onCreated: (agent: Agent) => void }) {
  const { workspace } = useShell();
  const choices = useQuery(modelChoicesQuery(workspace.id));
  // Sending it again after a lost answer must not add a second one.
  const [agentId, setAgentId] = useState(() => crypto.randomUUID());
  const [start] = useState(() => ({ name: "", face: someFace(), instructions: "" }));
  const [written, setWritten] = useState(start);
  const [picked, setPicked] = useState<AskModel | null>(null);
  const values: AgentInput = { ...written, model: picked ?? startingModel(choices.data) };
  const [draft] = useState(formDraft);
  const isUnsaved =
    written.name !== "" ||
    written.instructions !== "" ||
    written.face !== start.face ||
    picked !== null;
  useEffect(() => {
    draft.set(isUnsaved);
  }, [draft, isUnsaved]);
  const create = useChange(workspace.id, (input: AgentInput) =>
    call(endpoints.createAgent, { workspaceId: workspace.id, agentId }, input),
  );
  return (
    <AgentForm
      values={values}
      isLocked={create.isPending}
      onChange={({ model, ...change }) => {
        if (model) {
          setPicked(model);
        } else {
          setWritten({ ...written, ...change });
        }
      }}
      onSubmit={() => {
        create.mutate(values, {
          onSuccess: (agent) => {
            draft.set(false);
            onCreated(agent);
          },
          onError: (error) => {
            if (codeOf(error) === "already_created") {
              setAgentId(crypto.randomUUID());
            }
            if (codeOf(error) === "model_removed") {
              setPicked(null);
            }
          },
        });
      }}
    >
      <LeaveGuard draft={draft} />
      {create.error ? (
        <ErrorText>
          {codeOf(create.error) === "already_created"
            ? "An earlier try already created an agent. You find it under Agents. Create agent now adds this one too."
            : explain(create.error)}
        </ErrorText>
      ) : null}
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
        <PendingButton icon={Plus} type="submit" pending={create.isPending}>
          Create agent
        </PendingButton>
      </DialogFooter>
    </AgentForm>
  );
}
