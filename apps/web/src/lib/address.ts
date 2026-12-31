import { uuid } from "@company/shared";
import { createParser, parseAsArrayOf } from "nuqs";

/** Leaves out what the schema does not know, so that a changed address opens all the same. */
export const listOf = <Value extends string>(schema: {
  safeParse: (text: string) => { data?: Value | undefined };
}) =>
  parseAsArrayOf(
    createParser<Value>({
      parse: (text) => schema.safeParse(text).data ?? null,
      serialize: String,
    }),
  ).withDefault([]);

export const parseAsId = createParser<string | null>({
  parse: (text) => uuid.safeParse(text).data ?? null,
  serialize: String,
});
