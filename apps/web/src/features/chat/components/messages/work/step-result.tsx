import type { Change } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { use } from "react";
import { ErrorText } from "@/components/common/feedback";
import { Spinner } from "@/components/ui/spinner";
import { stepResultsQuery } from "@/features/chat/api/queries";
import { TaskContext } from "@/features/chat/parts/thread-context";
import { Markdown } from "@/features/editor/parts/markdown";
import { Whole } from "@/features/requests/parts/request-content";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";

export function StepResult({
  position,
  place,
  status,
  isOutput = false,
}: {
  position: number;
  place: number;
  /** How a call to a connected tool ended. Its answer is shown as it came. */
  status?: Extract<Change, { kind: "connected" }>["status"] | undefined;
  /** Plain text from a command or a browser page. */
  isOutput?: boolean;
}) {
  const { workspace } = useShell();
  const conversationId = use(TaskContext)?.conversation.id ?? "";
  const { data, error } = useQuery(stepResultsQuery(workspace.id, conversationId, position));
  if (error && !data) {
    return <ErrorText>{explain(error)}</ErrorText>;
  }
  if (data && status) {
    if (status === "unknown" || status === "blocked") {
      return <p className="wrap-anywhere">{data.results[place]}</p>;
    }
    return <Whole label="Server reply" text={data.results[place] ?? ""} />;
  }
  if (data && isOutput) {
    return <Output text={data.results[place] ?? ""} />;
  }
  return data ? (
    <Markdown workspaceId={workspace.id} text={data.results[place] ?? ""} />
  ) : (
    <Spinner />
  );
}

/** The end of a long output is in sight, also while more of it arrives. */
export const Output = ({ text, isRunning = false }: { text: string; isRunning?: boolean }) => (
  <div className="flex max-h-60 flex-col-reverse overflow-y-auto">
    <pre aria-label="Output" className="font-mono text-xs wrap-anywhere whitespace-pre-wrap">
      {text || (isRunning ? "No output yet" : "No output")}
    </pre>
  </div>
);
