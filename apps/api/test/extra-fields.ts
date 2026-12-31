import { answerSchemaOf, contracts } from "./contracts.ts";
import type { AnyEndpoint } from "./contracts.ts";

/**
 * Fields that answers have beyond their contract, each at its exact place and with its kind of value.
 * The server does not take them out, so a column that a query reads too much of would reach the
 * browser. These were there before anyone looked. Take one out when its answer is put right, and add
 * none.
 */
const KNOWN = new Set([
  "GET /api/workspaces/:workspaceId/devices .devices[].isReading: boolean",
  "POST /api/workspaces/:workspaceId/search .companies[].fit: number",
  "POST /api/workspaces/:workspaceId/search .contacts[].fit: number",
  "POST /api/workspaces/:workspaceId/search .deals[].fit: number",
  "POST /api/workspaces/:workspaceId/skill-sources/preview .gitHub.source.kind: string",
]);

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
  const names = ({ path }: AnyEndpoint) => path.split(":").length;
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
  const unknown = [...found].filter((field) => !KNOWN.has(field));
  if (unknown.length > 0) {
    throw new Error("Answers with fields beyond the contract:\n" + unknown.join("\n"));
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
