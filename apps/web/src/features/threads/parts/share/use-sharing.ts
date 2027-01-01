import type { ShareInput, Thread } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { agentsQuery } from "@/features/agents/api/queries";
import { conversationPath } from "@/features/chat/model/address";
import { useShareThread } from "@/features/threads/api/mutations";
import { sharePreviewQuery } from "@/features/threads/api/queries";
import { chosenIn, decideAll } from "@/features/threads/model/sharing";
import type { Decisions } from "@/features/threads/model/sharing";
import { codeOf } from "@/lib/api/refusal";

/** What someone decides about the copy of a thread, and sending exactly that. */
export function useSharing(workspaceId: string, thread: Thread, onClose: () => void) {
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
  return {
    agents,
    agent,
    // The list of agents can be older than what the preview says.
    offered: offered.map((it) => (it.id === data?.agent.id ? { ...it, ...data.agent } : it)),
    pick: (agentId: string | null) => {
      share.reset();
      // What another agent shows for the first time stays out until someone looks.
      if (data) {
        setDecided(decisions);
      }
      setPicked(agentId);
    },
    preview,
    decisions,
    decide: setDecided,
    files,
    setFiles,
    chosen,
    share,
    isFixed: share.isPending || sent !== undefined,
    submit: () => {
      if (chosen) {
        const { name: _, ...rest } = chosen;
        const input = sent ?? { id: crypto.randomUUID(), ...rest };
        setSent(input);
        share.mutate(input);
      }
    },
  };
}

export type Sharing = ReturnType<typeof useSharing>;
