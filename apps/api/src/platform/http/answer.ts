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

const node = z.record(z.string(), z.unknown());
const withFields = z.object({ properties: node });
/** The names of all fields that a schema has, in its JSON form. */
function namesIn(part: unknown): Array<string> {
  if (Array.isArray(part)) {
    return part.flatMap(namesIn);
  }
  const { data } = node.safeParse(part);
  const names = Object.keys(withFields.safeParse(part).data?.properties ?? {});
  return data ? [...names, ...Object.values(data).flatMap(namesIn)] : [];
}

export const isWrongAnswer = (error: unknown): error is WrongAnswer =>
  error instanceof Error && error.name === "WrongAnswer";

/** Such as `issues[].title invalid_type`. A key that the schema does not name can be private text. */
function placesOf(schema: z.ZodType, { issues }: z.ZodError) {
  const names = new Set(namesIn(z.toJSONSchema(schema, { unrepresentable: "any" })));
  const places = issues.map(({ code, path }) => {
    const steps = path.map((step) => {
      if (typeof step === "number") {
        return "[]";
      }
      return typeof step === "string" && names.has(step) ? "." + step : ".*";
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
