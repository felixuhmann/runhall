import type { ShareInput, Thread } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { FormField } from "@/components/common/form-field";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { agentsQuery } from "@/features/agents/api/queries";
import { conversationPath } from "@/features/chat/model/address";
import { AgentFace } from "@/features/people/parts/names";
import { useShareThread } from "@/features/threads/api/mutations";
import { sharePreviewQuery } from "@/features/threads/api/queries";
import { chosenIn, decideAll } from "@/features/threads/model/sharing";
import type { Decisions } from "@/features/threads/model/sharing";
import { explainShare } from "@/features/threads/model/wording";
import { Facts } from "@/features/threads/parts/share/facts";
import { Messages } from "@/features/threads/parts/share/messages";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

/** Copies an Only me thread into a new Shared one, once its person has looked at what goes along. */
export function ShareThreadDialog({
  workspaceId,
  thread,
  onClose,
  finalFocus,
}: {
  workspaceId: string;
  thread: Thread;
  onClose: () => void;
  finalFocus: false | (() => HTMLElement | null);
}) {
  const { workspace } = useShell();
  const navigate = useNavigate();
  const agents = useQuery(agentsQuery(workspaceId));
  const offered = (agents.data ?? []).filter(
    ({ access, canUse }) => access.kind === "public" && canUse,
  );
  const [picked, setPicked] = useState<string | null>(null);
  const agent = offered.find(({ id }) => id === (picked ?? thread.agent.id));
  const query = sharePreviewQuery(workspaceId, thread.id, agent?.id ?? "");
  const preview = useQuery({ ...query, enabled: agent !== undefined });
  // Everything goes along until someone decides otherwise.
  const [decided, setDecided] = useState<Decisions>();
  const [files, setFiles] = useState<ReadonlySet<string>>(new Set());
  const [sent, setSent] = useState<ShareInput>();
  const { data } = preview;
  // The list of agents can be older than what stands below it.
  const options = offered.map((it) => (it.id === data?.agent.id ? { ...it, ...data.agent } : it));
  const decisions = decided ?? decideAll(data?.messages ?? [], true);
  const chosen = data && chosenIn(data, decisions, files);

  const share = useShareThread(workspaceId, thread.id, {
    onShared: async (copy) => {
      onClose();
      await navigate(conversationPath(workspaceId, copy.agent.id, copy.id));
    },
    onError: async (error) => {
      if (codeOf(error) === undefined) {
        // It may have worked. Only the same request finds that out.
        return;
      }
      setSent(undefined);
      if (codeOf(error) === "changed_elsewhere") {
        setDecided(decisions);
        await preview.refetch();
      }
    },
  });
  const isFixed = share.isPending || sent !== undefined;

  return (
    <Dialog
      open
      onOpenChange={() => {
        if (!share.isPending) {
          onClose();
        }
      }}
    >
      <DialogContent
        finalFocus={finalFocus}
        className="flex max-h-[90dvh] flex-col overflow-hidden sm:max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle>Share with workspace</DialogTitle>
          <DialogDescription>
            This copies messages into a new Shared thread in {workspace.name}. The original stays
            with you.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex min-h-0 flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (chosen) {
              const { name: _, ...rest } = chosen;
              const input = sent ?? { id: crypto.randomUUID(), ...rest };
              setSent(input);
              share.mutate(input);
            }
          }}
        >
          <div className="-mx-4 grid min-h-0 content-start gap-4 overflow-y-auto overscroll-contain px-4 py-1">
            {agents.error ? (
              <ErrorText>{explain(agents.error)}</ErrorText>
            ) : agents.data && offered.length === 0 ? (
              <p>
                Only a public agent can have a Shared thread, and there is none here that you can
                use.
              </p>
            ) : (
              <FormField label="Agent">
                {(control) => (
                  <Select
                    items={options.map(({ id, name }) => ({ value: id, label: name }))}
                    value={agent?.id ?? null}
                    disabled={isFixed}
                    onValueChange={(next) => {
                      share.reset();
                      // What another agent shows for the first time stays out until someone looks.
                      if (data) {
                        setDecided(decisions);
                      }
                      setPicked(next);
                    }}
                  >
                    <SelectTrigger {...control} className="w-full">
                      <SelectValue className="min-w-0" placeholder="Choose a public agent" />
                    </SelectTrigger>
                    <SelectContent alignItemWithTrigger={false}>
                      {options.map(({ id, name, face }) => (
                        <SelectItem key={id} value={id} label={name}>
                          <AgentFace face={face} />
                          <span className="truncate">{name}</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </FormField>
            )}
            {agent === undefined ? null : preview.error ? (
              <ErrorText>{explain(preview.error)}</ErrorText>
            ) : data ? (
              <>
                <Facts preview={data} name={chosen?.name} />
                <Messages
                  preview={data}
                  decisions={decisions}
                  files={files}
                  isFixed={isFixed}
                  onDecide={setDecided}
                  onFiles={setFiles}
                />
              </>
            ) : (
              <Skeleton className="h-48" />
            )}
          </div>
          {share.error ? <ErrorText>{explainShare(share.error)}</ErrorText> : null}
          <DialogFooter className="shrink-0">
            <DialogClose render={<Button variant="outline" />} disabled={share.isPending}>
              Cancel
            </DialogClose>
            <PendingButton
              icon={Users}
              type="submit"
              pending={share.isPending}
              disabled={!chosen || preview.isFetching || preview.error !== null}
            >
              Share with workspace
            </PendingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
