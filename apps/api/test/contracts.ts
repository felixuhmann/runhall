import { api } from "@company/shared";
import type { Contract } from "@company/shared";
import { z } from "zod";

const groups: Record<string, Record<string, Contract>> = api;

/** What a request sends, or null when the endpoint takes no body. Unknown for one of any kind. */
export type BodyOf<C extends Contract> = C extends { json: infer S extends z.ZodType }
  ? z.input<S>
  : "json" extends keyof C
    ? unknown
    : null;
export type AnswerOf<C extends Contract> = C extends { response: infer S extends z.ZodType }
  ? z.output<S>
  : never;

/** Reads a successful answer. */
export const answerIn = <C extends Contract>(contract: C, body: unknown) =>
  z.custom<AnswerOf<C>>().parse(contract.response?.parse(body));

/** Every endpoint of the contract, with a name such as `issues.read`. */
export const contracts: Array<[string, Contract]> = Object.entries(groups).flatMap(([group, its]) =>
  Object.entries(its).map(([name, contract]): [string, Contract] => [`${group}.${name}`, contract]),
);
