import type { PageEdit } from "@company/shared";
import { Link } from "react-router";
import { conversationPath } from "@/features/chat/model/conversations";
import { AgentFace, PersonAvatar } from "@/features/people/parts/names";
import { useShell } from "@/hooks/use-shell";
import { formatInstant } from "@/lib/format/time";

/** The name of whoever saved something, with the face of an agent before it. */
export function Author({ by: { name, face } }: { by: PageEdit["by"] }) {
  return (
    <>
      {face ? <span aria-hidden>{face} </span> : null}
      {name}
    </>
  );
}

/** The same as a picture, beside the name. */
export function AuthorFace({ by: { name, face } }: { by: PageEdit["by"] }) {
  return face === null ? <PersonAvatar name={name} /> : <AgentFace face={face} />;
}

/** Leads to where an agent saved a page. Shows nothing to someone who cannot open that thread. */
export function ThreadLink({ thread }: Pick<PageEdit, "thread">) {
  const { workspace } = useShell();
  return thread ? (
    <Link
      to={conversationPath(workspace.id, thread.agentId, thread.conversationId)}
      className="underline underline-offset-4 hover:text-foreground"
    >
      Open thread
    </Link>
  ) : null;
}

/** "Finance, 26 Dec 2026, 14:00 · Open thread" in a line of text. */
export function Edit({ edit: { by, at, thread } }: { edit: PageEdit }) {
  return (
    <>
      <Author by={by} />, {formatInstant(at)}
      {thread ? (
        <>
          {" · "}
          <ThreadLink thread={thread} />
        </>
      ) : null}
    </>
  );
}
