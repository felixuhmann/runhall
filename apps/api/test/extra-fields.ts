import { answerSchemaOf, contracts } from "./contracts.ts";
import type { AnyEndpoint } from "./contracts.ts";

const isObject = (value: unknown): value is object =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const kindOf = (value: unknown) =>
  value === null ? "null" : Array.isArray(value) ? "array" : typeof value;

/** Where `raw` has a field that is not in `parsed`, because a schema leaves out what it does not name. */
export function extraFields(raw: unknown, parsed: unknown, place = ""): Array<string> {
  if (Array.isArray(raw) && Array.isArray(parsed)) {
    return raw.flatMap((item, index) => extraFields(item, parsed[index], place + "[]"));
  }
  if (isObject(raw) && isObject(parsed)) {
    const known = new Map(Object.entries(parsed));
    return Object.entries(raw).flatMap(([name, value]) => {
      // Quoted when it is no plain word, so that a name like "a.b" is not taken for a place.
      const its = `${place}.${/^\w+$/u.test(name) ? name : JSON.stringify(name)}`;
      return known.has(name)
        ? extraFields(value, known.get(name), its)
        : [`${its}: ${kindOf(value)}`];
    });
  }
  return [];
}

const names = ({ path }: AnyEndpoint) => path.split(":").length;

/** The endpoint that answers at an address. Words in a path come before the names of parts, as on the server. */
export function contractOf(
  method: string,
  address: string,
  all: Array<AnyEndpoint> = contracts.map(([, endpoint]) => endpoint),
) {
  const [path = ""] = address.split("?", 1);
  const parts = path.split("/");
  const fitting = all.filter((endpoint) => {
    const its = endpoint.path.split("/");
    return (
      endpoint.method === method &&
      its.length === parts.length &&
      its.every((part, index) => part.startsWith(":") || part === parts[index])
    );
  });
  return fitting.toSorted((one, other) => names(one) - names(other))[0];
}

/** Fails when a successful answer says more than its contract, or something else. */
export async function expectNoExtraFields(endpoint: AnyEndpoint, response: Response) {
  const { method, path } = endpoint;
  const schema = answerSchemaOf(endpoint);
  const isJson = response.headers.get("content-type")?.includes("application/json");
  if (!response.ok || !isJson || !schema) {
    return;
  }
  const raw: unknown = await response.clone().json();
  const found = new Set(
    extraFields(raw, schema.parse(raw)).map((field) => `${method} ${path} ${field}`),
  );
  if (found.size > 0) {
    throw new Error("Answers with fields beyond the contract:\n" + [...found].join("\n"));
  }
}

/** The same for whatever answers at an address. One without a contract passes. */
export async function checkAnswer(method: string, address: string, response: Response) {
  const contract = contractOf(method, address);
  if (contract) {
    await expectNoExtraFields(contract, response);
  }
  return response;
}
