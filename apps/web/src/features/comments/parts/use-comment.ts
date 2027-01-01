import { createCommentInput } from "@company/shared";
import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { useInPlace } from "@/features/comments/api/mutations";
import type { CommentPlace } from "@/features/comments/api/mutations";
import { newDraft, toStored, withLinks } from "@/features/comments/model/comments";
import type { CommentDraft, CommentDrafts } from "@/features/comments/model/comments";
import { explainComment } from "@/features/comments/model/wording";

export interface CommentWriting {
  place: CommentPlace;
  drafts: CommentDrafts;
  /** Of this box among the `drafts`. */
  name: string;
  /** What it begins with. Later changes to it do nothing. */
  start?: CommentDraft;
  send: (id: string, body: string) => Promise<void>;
  /**
   * Comes before a comment that names an agent, because the agent reads the issue at once. Left out
   * for a change to a comment, which no agent hears about and which offers none.
   */
  saveText?: (() => Promise<boolean>) | undefined;
  onSent?: () => void;
  /** Why it cannot be sent yet, for what stands around the words. */
  check?: () => string | null;
}

/** A comment while someone writes it. Its words stay among the `drafts` until they are saved. */
export function useComment({
  place,
  drafts,
  name,
  start,
  send,
  saveText,
  onSent,
  check,
}: CommentWriting) {
  const [first] = useState(() => start ?? newDraft());
  const [draft, setDraft] = useState(() => drafts.get(name) ?? first);
  const [problem, setProblem] = useState<string | null>(null);
  const [isSavingText, setIsSavingText] = useState(false);
  const save = useInPlace(place.scope, ({ id, body }: { id: string; body: string }) =>
    send(id, body),
  );
  const isPending = isSavingText || save.isPending;
  const write = (next: CommentDraft) => {
    setDraft(next);
    setProblem(null);
    drafts.set(name, next.text.trim() && next.text !== first.text ? next : null);
  };
  /** For a comment to an agent, which must find the text of the issue as it is now. */
  const saveTextFirst = async (saveIt: () => Promise<boolean>) => {
    setIsSavingText(true);
    const isSaved = await saveIt();
    setIsSavingText(false);
    if (!isSaved) {
      setProblem(
        "The text of the issue is not saved, and the agent would not see it. Save that first.",
      );
    }
    return isSaved;
  };
  const submit = async () => {
    if (isPending) {
      return;
    }
    const body = createCommentInput.shape.body.safeParse(withLinks(toStored(draft), location));
    const wrong = body.success ? (check?.() ?? null) : (body.error.issues[0]?.message ?? null);
    if (!body.success || wrong) {
      setProblem(wrong);
      return;
    }
    setProblem(null);
    const isForAgent = !start && draft.mentions.some(({ kind }) => kind === "agent");
    if (isForAgent && saveText && !(await saveTextFirst(saveText))) {
      return;
    }
    save.mutate(
      { id: draft.id, body: body.data },
      {
        onSuccess: () => {
          write(newDraft());
          onSent?.();
        },
      },
    );
  };
  const refused = problem ?? (save.error ? explainComment(save.error, place.what) : null);
  return { draft, write, submit, isPending, refused };
}

/** What was selected in a box before the last change, which the change itself does not say. */
export function useSelectedBefore(input: RefObject<HTMLTextAreaElement | null>) {
  const selected = useRef({ start: 0, end: 0 });
  useEffect(() => {
    const box = input.current;
    const remember = () => {
      if (box) {
        selected.current = { start: box.selectionStart, end: box.selectionEnd };
      }
    };
    // `onBeforeInput` of React does not come when something is deleted.
    box?.addEventListener("beforeinput", remember);
    return () => box?.removeEventListener("beforeinput", remember);
  }, [input]);
  return selected;
}
