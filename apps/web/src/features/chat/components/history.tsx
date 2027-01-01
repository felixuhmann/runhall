import { MessagePrimitive } from "@assistant-ui/react";
import type { Ref } from "react";
import { SentFiles } from "@/features/chat/components/files";
import { writerIn } from "@/features/chat/model/messages";
import type { Copied } from "@/features/chat/model/turns";
import { Markdown } from "@/features/editor/parts/markdown";
import { useShell } from "@/hooks/use-shell";
import { formatInstant } from "@/lib/format/time";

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
              <p className="text-xs wrap-anywhere text-muted-foreground">
                <span className="font-medium text-foreground">
                  {writerIn(names, { by, for: person })}
                </span>
                {" · "}
                <time dateTime={at}>{formatInstant(at)}</time>
              </p>
              <Words text={text} isAnswer={isAnswer} />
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

function Words({ text, isAnswer }: Pick<Copied, "text" | "isAnswer">) {
  const { workspace } = useShell();
  if (text === "") {
    return null;
  }
  return isAnswer ? (
    <Markdown workspaceId={workspace.id} text={text} />
  ) : (
    <p className="wrap-anywhere whitespace-pre-wrap">{text}</p>
  );
}
