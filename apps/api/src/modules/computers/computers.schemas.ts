import { FILE_LIMIT } from "@company/shared";
import { z } from "zod";

/** Where the control server of a computer listens while it is awake. */
export interface Address {
  id: string;
  port: number;
}

/** How the model names a command: the step that ran it, and which call of that step it was. */
export const commandId = ({ step, call }: { step: number; call: number }) => `${step}-${call}`;
export function readCommandId(id: string): { step: number; call: number } | null {
  const [step, call] = (/^(\d{1,9})-(\d{1,9})$/u.exec(id) ?? []).slice(1).map(Number);
  return step && call ? { step, call } : null;
}

/** The longest that one call waits. */
export const WAIT = 600;
export const wait = z.int().min(0).max(WAIT).default(120);
/** A person who allows a call sees every character of it, in the order it has. */
const visible = /^(?:[^\p{Cc}\p{Cf}\p{Cs}]|[\t\n])*$/u;
export const filePath = z.string().min(1).max(4000).regex(visible);
/** Those that go to another agent with one message. */
export const handedOver = z.array(filePath).max(FILE_LIMIT).default([]);
export const runInput = z.object({
  command: z.string().min(1).max(100_000).regex(visible),
  wait,
});

/** Where a command went, as it was written down before it was sent. */
export const destination = z.object({ computerId: z.uuid(), home: z.iso.datetime() });
