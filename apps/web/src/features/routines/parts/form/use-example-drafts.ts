import { useState } from "react";
import { localTimeZone } from "@/components/common/time-zone";
import { examples, startOf } from "@/features/routines/model/examples";
import type { Example } from "@/features/routines/model/examples";
import { changedIn } from "@/features/routines/model/form";
import type { RoutineValues } from "@/features/routines/model/form";

const BLANK = "";

/** The form with nothing written yet, or with the texts of an example. */
const beginningOf = (blank: RoutineValues, example: Example | null): RoutineValues =>
  example
    ? {
        ...blank,
        name: example.name,
        instruction: example.instruction,
        when: [startOf(example, localTimeZone)],
      }
    : blank;

/** What stands in the form of a new routine, which begins empty or with an example. */
export function useExampleDrafts(blank: RoutineValues) {
  const [isExample, setIsExample] = useState(false);
  const [example, setExample] = useState<Example | null>(null);
  // What someone changed about an example stays while they look at another one.
  const [drafts, setDrafts] = useState<ReadonlyMap<string, RoutineValues>>(new Map());
  const from = (isExample && example) || null;
  const key = from?.name ?? BLANK;
  const values = drafts.get(key) ?? beginningOf(blank, from);
  return {
    /** Whether the examples are in sight. */
    isExample,
    setIsExample,
    example,
    setExample,
    values,
    isUnsaved: [...drafts].some(([name, draft]) => {
      const begun = examples.find((it) => it.name === name) ?? null;
      return Object.keys(changedIn(beginningOf(blank, begun), draft)).length > 0;
    }),
    write: (change: Partial<RoutineValues>) => {
      setDrafts(new Map(drafts).set(key, { ...values, ...change }));
    },
  };
}
export type ExampleDrafts = ReturnType<typeof useExampleDrafts>;
