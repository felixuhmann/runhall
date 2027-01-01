import { z } from "zod";

const MOST = 5;

/** An answer that does not fit its contract. It holds where, and nothing of what was in it. */
class WrongAnswer extends Error {
  override readonly name = "WrongAnswer";
  readonly places: Array<string>;

  constructor(places: Array<string>) {
    super("An answer does not fit its contract");
    this.places = places;
  }
}

type Part = z.core.JSONSchema.BaseSchema;
const isPart = (part: unknown): part is Part => typeof part === "object" && part !== null;

/** A part of a schema in its JSON form, with what it refers to and each form that it can have. */
function formsOf(part: Part, whole: Part): Array<Part> {
  const its = part.$ref?.split("/").at(-1);
  const named = its === "#" ? whole : its && whole.$defs?.[its];
  const forms = [named, ...(part.anyOf ?? []), ...(part.oneOf ?? []), ...(part.allOf ?? [])];
  return [part, ...forms.filter(isPart).flatMap((form) => formsOf(form, whole))];
}

export const isWrongAnswer = (error: unknown): error is WrongAnswer =>
  error instanceof Error && error.name === "WrongAnswer";

/** Such as `issues[].title invalid_type`. A key that the schema does not name can be private text. */
function placesOf(schema: z.ZodType, { issues }: z.ZodError) {
  const whole = z.toJSONSchema(schema, { unrepresentable: "any" });
  const places = issues.map(({ code, path }) => {
    let parts = formsOf(whole, whole);
    const steps = path.map((step) => {
      const fields = parts.map(({ properties }) => properties?.[String(step)]).filter(isPart);
      const items = parts.flatMap((it) => [it.items ?? [], it.prefixItems ?? []].flat());
      const ofRecord = parts.map((it) => it.additionalProperties).filter(isPart);
      const isField = fields.length > 0 && ofRecord.length === 0;
      parts = [...fields, ...items.filter(isPart), ...ofRecord].flatMap((it) => formsOf(it, whole));
      if (typeof step === "number") {
        return "[]";
      }
      return isField ? "." + String(step) : ".*";
    });
    return `${steps.join("").replace(/^\./u, "") || "the top"} ${code}`;
  });
  return [...new Set(places)].slice(0, MOST);
}

/** Gives what the contract says of an answer and nothing beyond it. */
export function checkAnswer<S extends z.ZodType>(schema: S, answer: unknown): z.output<S> {
  const { data, error } = schema.safeParse(answer);
  if (error) {
    throw new WrongAnswer(placesOf(schema, error));
  }
  return data;
}
