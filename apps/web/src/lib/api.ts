import { problem } from "@company/shared";
import type { ProblemCode } from "@company/shared";
import { z } from "zod";

type PathParam<Path extends string> = Path extends `${string}:${infer Name}/${infer Rest}`
  ? Name | PathParam<Rest>
  : Path extends `${string}:${infer Name}`
    ? Name
    : never;

interface Endpoint<Path extends string, Input extends z.ZodType, Output extends z.ZodType> {
  method: string;
  path: Path;
  input: Input;
  output: Output;
}

/** A request the server turned down. `error` is the contract's code or Better Auth's. */
export class Refusal extends Error {
  readonly error: string;

  constructor(error: string) {
    super(error);
    this.error = error;
  }
}

const contractBody = problem.transform(({ error }) => error);
const authBody = z.object({ code: z.string() }).transform(({ code }) => code);
const refusal = z.object({ error: z.string() });

export function reasonOf(error: unknown): string | undefined {
  return refusal.safeParse(error).data?.error;
}

/** The contract's code for a failure, or undefined when the server gave no such answer. */
export function codeOf(error: unknown): ProblemCode | undefined {
  return problem.safeParse(error).data?.error;
}

export function fillPath<Path extends string>(
  path: Path,
  params: Record<PathParam<Path>, string>,
): string {
  const values = new Map<string, string>(Object.entries(params));
  return path.replaceAll(/:(\w+)/g, (_, name: string) => {
    const value = values.get(name);
    if (!value) {
      throw new Error(`Missing ${name} for ${path}`);
    }
    return encodeURIComponent(value);
  });
}

function reasonIn(body: string): string | undefined {
  try {
    return contractBody.or(authBody).safeParse(JSON.parse(body)).data;
  } catch {
    return undefined;
  }
}

async function send<Output extends z.ZodType>(
  method: string,
  path: string,
  body: unknown,
  output: Output,
  options?: Pick<RequestInit, "signal" | "keepalive">,
): Promise<z.output<Output>> {
  const request: RequestInit = { method, ...options };
  if (body !== null) {
    request.body = JSON.stringify(body);
    request.headers = { "Content-Type": "application/json" };
  }
  const response = await fetch(path, request);
  const text = await response.text();
  if (response.ok) {
    return output.parse(text ? JSON.parse(text) : null);
  }
  const reason = reasonIn(text) ?? (response.status === 429 ? "too_many_requests" : undefined);
  throw reason ? new Refusal(reason) : new Error(`${method} ${path} answered ${response.status}`);
}

export async function call<Path extends string, Input extends z.ZodType, Output extends z.ZodType>(
  endpoint: Endpoint<Path, Input, Output>,
  params: Record<PathParam<Path>, string>,
  input: z.input<Input>,
  signal?: AbortSignal,
  /** For a window that closes. The browser still delivers the request, up to 64 KiB. */
  keepalive = false,
): Promise<z.output<Output>> {
  const path = fillPath(endpoint.path, params);
  const options = { signal: signal ?? null, keepalive };
  return await send(endpoint.method, path, input, endpoint.output, options);
}

/** Better Auth's own endpoints, which use the session cookie and sit outside the contract. */
export async function callAuth(
  path:
    | "sign-up/email"
    | "request-password-reset"
    | "reset-password"
    | "send-verification-email"
    | "sign-out",
  body: Record<string, string>,
): Promise<void> {
  await send("POST", `/api/auth/${path}`, body, z.unknown());
}

const signedIn = z.object({ user: z.object({ id: z.string() }) });

/** Returns the ID of the account the session now belongs to. */
export async function signIn(input: { email: string; password: string }): Promise<string> {
  const { user } = await send("POST", "/api/auth/sign-in/email", input, signedIn);
  return user.id;
}

/** Works again when repeated, until the link expires. */
export async function verifyEmail(token: string): Promise<true> {
  const search = new URLSearchParams({ token });
  await send("GET", `/api/auth/verify-email?${search.toString()}`, null, z.unknown());
  return true;
}
