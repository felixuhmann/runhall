import { api, endpoints } from "@company/shared";
import type { Contract } from "@company/shared";
import { z } from "zod";

const groups: Record<string, Record<string, Contract>> = api;

/** Of an area that is not in `api` yet. */
interface OldEndpoint {
  method: string;
  path: string;
  input: z.ZodType;
  output: z.ZodType;
}
export type AnyEndpoint = Contract | OldEndpoint;

type SchemaIn<E, New extends string, Old extends string> =
  E extends Record<New, infer S extends z.ZodType>
    ? S
    : E extends Record<Old, infer S extends z.ZodType>
      ? S
      : never;
/** What a request sends, or null when the endpoint takes no body. */
export type BodyOf<E extends AnyEndpoint> = [SchemaIn<E, "json", "input">] extends [never]
  ? null
  : z.input<SchemaIn<E, "json", "input">>;
export type AnswerOf<E extends AnyEndpoint> = z.output<SchemaIn<E, "response", "output">>;

/** The schema of a body, or null for an endpoint that takes none. */
export function bodySchemaOf(endpoint: AnyEndpoint) {
  const schema = "output" in endpoint ? endpoint.input : endpoint.json;
  return schema === undefined || schema.type === "null" ? null : schema;
}
/** The schema of an answer. One without it answers with something else than JSON. */
export const answerSchemaOf = (endpoint: AnyEndpoint) =>
  "output" in endpoint ? endpoint.output : endpoint.response;
/** The schema of one message of a stream. */
export const eventSchemaOf = (endpoint: AnyEndpoint) =>
  "output" in endpoint ? undefined : endpoint.event;
/** Reads a successful answer. */
export const answerIn = <E extends AnyEndpoint>(endpoint: E, body: unknown) =>
  z.custom<AnswerOf<E>>().parse(answerSchemaOf(endpoint)?.parse(body));

/** Every endpoint of the contract, with a name such as `issues.read`. */
export const contracts: Array<[string, AnyEndpoint]> = [
  ...Object.entries(endpoints),
  ...Object.entries(groups).flatMap(([group, its]) =>
    Object.entries(its).map(([name, contract]): [string, AnyEndpoint] => [
      `${group}.${name}`,
      contract,
    ]),
  ),
];
