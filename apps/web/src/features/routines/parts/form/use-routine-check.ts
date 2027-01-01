import type { Routine } from "@company/shared";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { localTimeZone } from "@/components/common/time-zone";
import {
  inWords,
  refusedIn,
  thenOf,
  wordsAbout,
  wordsAboutStart,
} from "@/features/routines/model/form";
import type { RoutineValues } from "@/features/routines/model/form";
import { useChoices } from "@/features/routines/parts/form/use-choices";
import { useFormDraft } from "@/hooks/use-form-draft";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";
import { formatNames } from "@/lib/format/names";

/** What the notice says already. */
const SAID_ABOVE: ReadonlySet<unknown> = new Set(["changed_elsewhere", "already_created"]);

export interface Checked {
  /** Null for a new one. */
  routine: Routine | null;
  /** Null until someone chose one. */
  agentId: string | null;
  values: RoutineValues;
  /** Who is in `alsoHear` of the routine or the suggestion. Their names are here before the others load. */
  hearers: Routine["alsoHear"];
  /** What of the values someone wrote here, or an agent or an example for them. The chat gets it. */
  written: Partial<RoutineValues>;
  /** Whether closing the form loses something that a person wrote. */
  isUnsaved: boolean;
  /** Stands above everything and takes the place of Save. It can save too. */
  notice?: ((save: () => void) => ReactNode) | null;
  save: {
    isPending: boolean;
    error: Error | null;
    /** What else came of the last try. */
    problem?: string | undefined;
  };
  onSave: () => void;
}

/** What is wrong with the form of a routine, and what it says when someone saves or leaves. */
export function useRoutineCheck({
  routine,
  agentId,
  values,
  hearers,
  written,
  isUnsaved,
  notice,
  save,
  onSave,
}: Checked) {
  const form = useRef<HTMLFormElement>(null);
  const [tries, setTries] = useState(0);
  const choices = useChoices(agentId);
  const { isPending, error } = save;
  const refused = refusedIn(error);
  const isKnown = refused ?? (notice && SAID_ABOVE.has(codeOf(error)));
  const failure = save.problem ?? (error && !isKnown ? explain(error) : undefined);
  const own = wordsAbout(routine ? written : values);
  const then = thenOf(routine, values, localTimeZone);
  const problem = then && "problem" in then ? then.problem : null;
  const words = { ...(problem && { [problem.field]: problem.text }), ...own, ...refused };
  const isWrong =
    Object.keys({ ...own, ...(problem && { problem }) }).length > 0 ||
    values.when.some((start) => wordsAboutStart(start, choices.tools) !== undefined);
  const isTried = tries > 0;
  const names = new Map([...hearers.map(({ id, name }) => [id, name] as const), ...choices.names]);
  const told = inWords(written, {
    namesOf: (ids) => formatNames(ids.flatMap((id) => names.get(id) ?? [])),
    computers: choices.computers,
  });
  const mark = () => {
    setTries(tries + 1);
  };
  const trySave = () => {
    mark();
    if (agentId !== null && !isWrong) {
      onSave();
    }
  };
  const draft = useFormDraft(isUnsaved, told, isPending);
  useEffect(() => {
    if (tries > 0) {
      form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [tries, error]);
  return {
    /** For the form, whose first wrong field gets the focus after a try. */
    form,
    choices,
    words,
    /** When it runs next. */
    sentence: then && "sentence" in then ? then.sentence : undefined,
    failure,
    /** What someone wrote, in words for the chat or the clipboard. */
    told,
    isTried,
    /** Shows what is missing, without saving. */
    mark,
    trySave,
    draft,
  };
}
