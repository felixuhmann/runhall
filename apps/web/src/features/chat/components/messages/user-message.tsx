import { MessagePrimitive } from "@assistant-ui/react";
import { Blocks, Server } from "lucide-react";
import type { Ref } from "react";
import { Link } from "react-router";
import { SentFiles } from "@/features/chat/components/files";
import { History } from "@/features/chat/components/history";
import { Results } from "@/features/chat/components/messages/results";
import { RunBegan } from "@/features/chat/components/messages/run-began";
import type { Authors, ChatMessage } from "@/features/chat/model/messages";
import type { Started } from "@/features/chat/model/turns";
import { targetOf } from "@/features/editor/model/live-links";
import { LiveLink } from "@/features/editor/parts/live-link";
import { skillPath } from "@/features/skills/model/address";
import { useShell } from "@/hooks/use-shell";
import { formatNames } from "@/lib/format/names";

/** The version stays, also when the skill has changed since. */
function StartedSkill({ skill: { id, name, version } }: { skill: Started }) {
  const { workspace } = useShell();
  return (
    <Link
      to={skillPath(workspace.id, id)}
      className="flex max-w-[85%] items-center gap-1.5 rounded-sm px-2 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <Blocks aria-hidden className="size-3.5 shrink-0" />
      <span className="truncate">
        Started {name}, version {version}
      </span>
    </Link>
  );
}

/**
 * Where others write too, the name of its author stands above it, and only the reader's own is on
 * the right.
 */
export function UserMessage({
  message: { text, by, for: person, to, results, company, history, began, files, skills },
  authors,
  ref,
}: {
  message: Extract<ChatMessage, { role: "user" }>;
  authors: Authors | undefined;
  ref: Ref<HTMLDivElement> | undefined;
}) {
  if (results) {
    return <Results results={results} />;
  }
  if (company) {
    return (
      <MessagePrimitive.Root className="flex items-center gap-2 px-2 text-xs text-muted-foreground">
        <Server aria-hidden className="size-3.5 shrink-0" />
        <p className="min-w-0 wrap-anywhere">You continued on the company server with {company}.</p>
      </MessagePrimitive.Root>
    );
  }
  if (began) {
    return <RunBegan began={began} ref={ref} />;
  }
  if (history) {
    return <History history={history} names={authors?.names ?? {}} ref={ref} />;
  }
  const isMine = !authors || by === undefined || by === authors.me;
  const author = authors && (by === undefined ? authors.names[authors.me] : authors.names[by]);
  const name = person
    ? `${author ?? "Someone"}, working for ${authors?.names[person] ?? "someone"}`
    : author;
  const isNote = to !== undefined;
  const readers = formatNames((to ?? []).flatMap((id) => authors?.names[id] ?? []));
  const receivers = person ? "" : ` to ${readers || "a teammate"}`;
  const note = `${name ?? "You"}${receivers} · starts no work`;
  return (
    <MessagePrimitive.Root
      ref={ref}
      className={`flex scroll-mt-6 flex-col gap-1 ${isMine ? "items-end" : "items-start"}`}
    >
      {name || isNote ? (
        <p className="px-2 text-xs wrap-anywhere text-muted-foreground">{isNote ? note : name}</p>
      ) : null}
      {text === "" ? null : (
        <div
          className={`max-w-[85%] rounded-[22px] px-[18px] py-2.5 leading-relaxed wrap-anywhere whitespace-pre-wrap sm:max-w-[70%] ${isNote ? "border border-dashed" : "bg-muted"}`}
        >
          <Written text={text} />
        </div>
      )}
      <SentFiles files={files ?? []} isMine={isMine} />
      {skills?.map((skill) => (
        <StartedSkill key={skill.id} skill={skill} />
      ))}
    </MessagePrimitive.Root>
  );
}

const LINK = /(<(?:issue|page|company|contact|deal|routine):[^\s<>]+>)/u;

/** What a person wrote. In a comment that came here, each issue, page, customer and routine is a link with its name. */
function Written({ text }: { text: string }) {
  const { workspace } = useShell();
  return text.split(LINK).map((part, index) => {
    const target = LINK.test(part) ? targetOf(part.slice(1, -1)) : undefined;
    return target ? (
      <LiveLink
        key={`${index} ${part}`}
        workspaceId={workspace.id}
        target={target}
        className="underline"
      />
    ) : (
      part
    );
  });
}
