import { useQueryClient } from "@tanstack/react-query";
import type { QueryKey } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { useIsShown } from "@/hooks/use-is-shown";
import { useShell } from "@/hooks/use-shell";
import { codeOf } from "@/lib/api/refusal";
import { editsOf, useChange } from "@/lib/api/use-change";

/** `now` is the thing as it is, when somebody else changed the same about it meanwhile. */
export type Answer<Now> = { isSaved: true } | { isSaved: false; now: Now | null };

/**
 * Changes one thing about what is on the screen, one after another. `refusal` says why that did not
 * work, or a notice does when its author is on another screen by then.
 */
export function useEdit<It extends { id: string; name: string }, Input>({
  shown,
  query: { queryKey },
  save,
  describe,
}: {
  shown: It;
  /** Holds what is shown. */
  query: { queryKey: QueryKey };
  save: (input: Input) => Promise<{ id: string }>;
  /** Why it was refused. `now` is how it stands, after it loaded again. */
  describe: (error: unknown, input: Input, now: It) => string;
}) {
  const { workspace } = useShell();
  const client = useQueryClient();
  const isShown = useIsShown();
  const [refusal, setRefusal] = useState<string | null>(null);
  const queue = editsOf(shown.id);
  const { mutateAsync, isPending } = useChange(workspace.id, save, queue);
  const sendNext = (input: Input): Promise<Answer<It>> =>
    mutateAsync(input).then(
      () => ({ isSaved: true }),
      (error: unknown) => {
        const now = client.getQueryData<It>(queryKey) ?? shown;
        const reason = describe(error, input, now);
        if (isShown.current) {
          setRefusal(reason);
        } else {
          toast.error(`${shown.name}: ${reason}`);
        }
        return { isSaved: false, now: codeOf(error) === "changed_elsewhere" ? now : null };
      },
    );
  return {
    /** Where the changes wait for each other. */
    queue,
    send: (input: Input) => {
      setRefusal(null);
      return sendNext(input);
    },
    /** Like `send`, but keeps the refusal of an earlier one. It may have come while someone chose. */
    sendNext,
    isPending,
    refusal,
    forget: () => {
      setRefusal(null);
    },
  };
}
export type EditState = Pick<
  ReturnType<typeof useEdit<{ id: string; name: string }, unknown>>,
  "isPending" | "refusal" | "forget"
>;

/** For a dialog about one line of text. `textOf` finds what stands there now. */
export const savesText =
  <It, Value>(
    send: (to: Value, seen: string) => Promise<Answer<It>>,
    textOf: (now: It) => string | null,
  ) =>
  async (to: Value, seen: string): Promise<Answer<string>> => {
    const answer = await send(to, seen);
    return answer.isSaved
      ? answer
      : { isSaved: false, now: answer.now && (textOf(answer.now) ?? "") };
  };
