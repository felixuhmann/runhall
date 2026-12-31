import { MessagePrimitive } from "@assistant-ui/react";
import type { Ref } from "react";
import { SentFiles } from "@/features/chat/components/files";
import { Markdown } from "@/features/editor/parts/markdown";
import { useShell } from "@/hooks/use-shell";
import { writerIn } from "@/features/chat/model/conversations";
import type { Copied } from "@/features/chat/model/conversations";
import { formatInstant } from "@/lib/messages";

/** What someone shared from a private thread. Nobody wrote it here, so it looks like no message. */
export function History({
  history,
  names,
  ref,
}: {
  history: Array<Copied>;
  names: Record<string, string>;
  ref: Ref<HTMLDivElement> | undefined;
}) {
  const { workspace } = useShell();
  const [first] = history;
  return (
    <MessagePrimitive.Root ref={ref} className="scroll-mt-6">
      <section
        aria-label="History"
        className="flex flex-col gap-5 rounded-xl border border-dashed bg-muted/40 p-4 text-sm leading-relaxed"
      >
        <p className="font-medium wrap-anywhere">
          Shared by {names[first?.sharedBy ?? ""] ?? "someone"} from a private thread
        </p>
        <ol className="flex flex-col gap-5">
          {history.map(({ position, text, by, for: person, isAnswer, at, files }) => (
            <li key={position} className="flex min-w-0 flex-col gap-1.5">
              <p className="text-xs text-muted-foreground wrap-anywhere">
                <span className="font-medium text-foreground">
                  {writerIn(names, { by, for: person })}
                </span>
                {" · "}
                <time dateTime={at}>{formatInstant(at)}</time>
              </p>
              {text === "" ? null : isAnswer ? (
                <Markdown workspaceId={workspace.id} text={text} />
              ) : (
                <p className="whitespace-pre-wrap wrap-anywhere">{text}</p>
              )}
              <SentFiles files={files} isMine={false} />
            </li>
          ))}
        </ol>
        <p className="border-t pt-3 text-xs text-muted-foreground">
          History ends here. Nothing above ran in this thread.
        </p>
      </section>
    </MessagePrimitive.Root>
  );
}
