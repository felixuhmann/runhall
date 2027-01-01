import type { UseMutationResult } from "@tanstack/react-query";
import { useState } from "react";
import type { z } from "zod";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { useFormDraft } from "./use-form-draft.ts";
import { useRetryId } from "./use-retry-id.ts";

interface Creating<Input extends { id: string }, Made, Field extends string> {
  mutation: Pick<UseMutationResult<Made, Error, Input>, "mutate" | "isPending">;
  schema: z.ZodType<Input>;
  /** What it is called, and what the button says. */
  what: string;
  action?: string;
  /** Which box a problem of the input belongs to. All others belong to the whole form. */
  fieldOf: (key: PropertyKey | undefined) => Field | undefined;
  nameOf: (made: Made) => string;
  /** Whether an earlier try, whose answer got lost, already made it as it is asked for now. */
  isAsSent: (made: Made, sent: Input) => boolean;
  onMade: (made: Made) => void;
  /** For something whose ID never changes, so that another try cannot add it again. */
  onTrashed?: () => void;
  /** Says why it was refused, or nothing when the form is gone by then. */
  onRefused?: (error: Error) => string | undefined;
}

/** Creates something for a form, with what is wrong with the last try. */
export function useCreate<Input extends { id: string }, Made, Field extends string>({
  mutation: { mutate, isPending },
  schema,
  what,
  action = `Create ${what}`,
  fieldOf,
  nameOf,
  isAsSent,
  onMade,
  onTrashed,
  onRefused = explain,
}: Creating<Input, Made, Field>) {
  const { id, renew } = useRetryId();
  const [problem, setProblem] = useState<Partial<Record<Field | "form", string>>>({});
  const blame = (field: Field | "form", words: string | undefined) => {
    const found: Partial<Record<Field | "form", string>> = {};
    if (words !== undefined) {
      found[field] = words;
    }
    setProblem(found);
  };
  /** Returns whether it is on its way. */
  const send = (asked: Omit<Input, "id">) => {
    const { data, error } = schema.safeParse({ ...asked, id });
    if (error) {
      const [issue] = error.issues;
      blame(fieldOf(issue?.path[0]) ?? "form", issue?.message);
      return false;
    }
    setProblem({});
    mutate(data, {
      onSuccess: (made) => {
        renew();
        if (isAsSent(made, data)) {
          onMade(made);
        } else {
          blame(
            "form",
            `An earlier try already created ${nameOf(made)}, before you changed this. ${action} adds this one too.`,
          );
        }
      },
      onError: (failure) => {
        if (codeOf(failure) === "already_created" && onTrashed) {
          onTrashed();
        } else if (codeOf(failure) === "already_created") {
          renew();
          blame(
            "form",
            `An earlier try already created this ${what}, and it is in Trash now. ${action} adds it again.`,
          );
        } else {
          blame("form", onRefused(failure));
        }
      },
    });
    return true;
  };
  return { send, isPending, problem, setProblem, action };
}

/** The same for a form that has to be saved or given up before it closes. `text` is what someone wrote. */
export function useCreateForm<Input extends { id: string }, Made, Field extends string>({
  text,
  onMade,
  ...rest
}: Creating<Input, Made, Field> & { text: Record<string, string> }) {
  const create = useCreate({
    ...rest,
    onMade: (made) => {
      draft.set(false);
      onMade(made);
    },
  });
  const written = Object.values(text).join("\n\n");
  const draft = useFormDraft(written.trim() !== "", written, create.isPending);
  return { ...create, draft };
}
