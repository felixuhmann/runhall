import type { AskedField } from "@company/shared";
import { z } from "zod";

const property = z.object({
  type: z.union([z.string(), z.array(z.string())]).optional(),
  title: z.string().optional(),
  description: z.string().optional(),
  enum: z.array(z.unknown()).optional(),
});
const objectSchema = z.object({
  properties: z.record(z.string(), z.unknown()).default({}),
  required: z.array(z.string()).default([]),
});

/** Such as Max results for maxResults or max_results. */
function titleOf(name: string): string {
  const words = name
    .replaceAll(/([a-z\d])([A-Z])/gu, "$1 $2")
    .replaceAll(/[_-]+/gu, " ")
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const kinds = new Map<string, AskedField["kind"]>([
  ["string", "text"],
  ["number", "number"],
  ["integer", "number"],
  ["boolean", "flag"],
]);

function fieldOf(name: string, schema: unknown, isRequired: boolean): AskedField | null {
  const { data } = property.safeParse(schema);
  const types = [data?.type ?? []].flat().filter((type) => type !== "null");
  const choices = data?.enum?.filter((choice) => choice !== null) ?? [];
  const words = choices.filter((choice) => typeof choice === "string");
  const kind = choices.length > 0 ? "choice" : types.length === 1 && kinds.get(types[0] ?? "");
  if (!data || !kind || words.length < choices.length) {
    return null;
  }
  const { title, description: about = "" } = data;
  return { name, title: title || titleOf(name), about, kind, choices: words, isRequired };
}

/**
 * What a form asks for a tool, those that it needs first. What only an agent can write, such as a list
 * of conditions, is left out. Null when the tool needs that.
 */
export function fieldsOf(inputSchema: unknown): Array<AskedField> | null {
  const { data } = objectSchema.safeParse(inputSchema);
  if (!data) {
    return null;
  }
  const { properties, required } = data;
  const all = Object.entries(properties).map(([name, schema]) => ({
    isRequired: required.includes(name),
    field: fieldOf(name, schema, required.includes(name)),
  }));
  if (all.some(({ isRequired, field }) => isRequired && !field)) {
    return null;
  }
  const fields = all.flatMap(({ field }) => field ?? []);
  return fields.toSorted((one, other) => Number(other.isRequired) - Number(one.isRequired));
}
