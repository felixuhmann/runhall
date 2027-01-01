import { editWorkspaceInput } from "@company/shared";
import type { z } from "zod";

export type Details = z.infer<typeof editWorkspaceInput>;
/** What someone wrote into the form and nobody saved yet. A field that is not here shows what is saved. */
export type Written = Partial<Details>;

/** In the order of the form. */
const FIELDS = ["name", "timeZone", "issuePrefix"] as const;

/** What was written, without the fields that say the same as `known`. It stays the same object if all stay. */
export function without(written: Written, known: Details): Written {
  const knownBy = new Map(Object.entries(known));
  const fields = Object.entries(written);
  const rest = fields.filter(([field, value]) => knownBy.get(field) !== value);
  return rest.length === fields.length ? written : Object.fromEntries(rest);
}

/** What to send, or what is wrong with each field. */
export function checked(details: Details) {
  const { data, error } = editWorkspaceInput.safeParse(details);
  const problemOf = (field: keyof Details) =>
    error?.issues.find(({ path }) => path[0] === field)?.message;
  return {
    input: data,
    problems: {
      name: problemOf("name"),
      timeZone: problemOf("timeZone"),
      issuePrefix: problemOf("issuePrefix"),
    },
    firstWrong: FIELDS.find((field) => problemOf(field) !== undefined),
  };
}
