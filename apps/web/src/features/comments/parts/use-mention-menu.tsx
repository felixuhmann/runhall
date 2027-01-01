import type { RefObject } from "react";
import { useTypedMenu } from "@/components/common/typed-menu";
import { mentionAt, offered, rewrite, wordsFor } from "@/features/comments/model/comments";
import type { CommentDraft } from "@/features/comments/model/comments";
import { AgentFace, PersonAvatar } from "@/features/people/parts/names";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { useMentionables } from "./use-mentionables.ts";

/** Offers teammates, and agents if they would hear about it, while someone types `@` and a name. */
export function useMentionMenu(
  draft: CommentDraft,
  write: (draft: CommentDraft) => void,
  input: RefObject<HTMLTextAreaElement | null>,
  hasAgents: boolean,
) {
  const { me } = useShell();
  const { data: all = [], error } = useMentionables();
  const others = all.filter(
    ({ kind, id }) => id !== me.user.id && (hasAgents || kind === "person"),
  );
  return useTypedMenu({
    input,
    text: draft.text,
    typedAt: mentionAt,
    label: hasAgents ? "Teammates and agents" : "Teammates",
    isPending: all.length === 0 && !error,
    find: (letters) => {
      const found = offered(letters, others);
      if (found?.length === 0) {
        return error ? explain(error) : `No matching teammate${hasAgents ? " or agent" : ""}.`;
      }
      return found ?? [];
    },
    wordsFor: (one) => wordsFor(one, all),
    draw: (one) => (
      <span className="flex min-w-0 items-center gap-3">
        <span className="flex w-6 shrink-0 justify-center">
          {one.kind === "agent" ? <AgentFace face={one.face} /> : <PersonAvatar name={one.name} />}
        </span>
        <span className="grid min-w-0">
          <span className="truncate font-medium">{one.name}</span>
          <span className="truncate text-xs text-muted-foreground">
            {one.kind === "agent" ? `Agent · ${one.note}` : one.note}
          </span>
        </span>
      </span>
    ),
    onWrite: (text, replaced, caret, one) => {
      const { start } = replaced;
      const picked = one && { kind: one.kind, id: one.id, start, words: wordsFor(one, all) };
      write(rewrite(draft, text, replaced, caret, picked));
    },
  });
}
