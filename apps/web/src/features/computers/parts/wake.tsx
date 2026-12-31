import { useQuery } from "@tanstack/react-query";
import { Power } from "lucide-react";
import { Link } from "react-router";
import { PendingButton } from "@/components/common/buttons";
import { ErrorText } from "@/components/common/feedback";
import { agentComputerPath } from "@/features/agents/model/address";
import { useWakeComputer } from "@/features/computers/api/mutations";
import { computerQuery } from "@/features/computers/api/queries";
import { wakeProblems } from "@/features/computers/model/wording";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

/** Stands in for the picture while the computer is asleep. */
export function Wake({ agentId }: { agentId: string }) {
  const {
    workspace: { id: workspaceId },
  } = useShell();
  const { data } = useQuery({ ...computerQuery(workspaceId, agentId), refetchInterval: 1000 });
  const wake = useWakeComputer(workspaceId, agentId);
  if (data?.state === "lost") {
    return (
      <p>
        Its files are missing. Open{" "}
        <Link className="underline" to={agentComputerPath(workspaceId, agentId)}>
          computer settings
        </Link>{" "}
        to start again.
      </p>
    );
  }
  const waking = data?.state === "waking";
  return (
    <>
      <p>
        {data && (data.state === "asleep" || data.state === "waking") && data.problem
          ? wakeProblems[data.problem]
          : waking
            ? "Waking up…"
            : "The computer is asleep."}
      </p>
      <div>
        <PendingButton
          icon={Power}
          pending={wake.isPending || waking}
          onClick={() => wake.mutate()}
        >
          Wake up
        </PendingButton>
      </div>
      {wake.error ? <ErrorText>{explain(wake.error)}</ErrorText> : null}
    </>
  );
}
