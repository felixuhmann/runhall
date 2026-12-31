import { endpoints, FILE_NAME_HEADER, problem } from "@company/shared";
import type {
  Blocked,
  Clash,
  KnownCustomer,
  PathParam,
  ProblemCode,
  ThreadFile,
} from "@company/shared";
import { z } from "zod";

interface Endpoint<Path extends string, Input extends z.ZodType, Output extends z.ZodType> {
  method: string;
  path: Path;
  input: Input;
  output: Output;
}

/**
 * A request the server turned down. `error` is the contract's code or Better Auth's. `agents` names
 * the agents that keep a role from being deleted, and `people` the teammates who cannot open the
 * thread of words for them, or the one who has used their budget. `requests` has the titles of the
 * cards that keep a thread from settling. `detail` says what is wrong with a skill, and `provider`
 * whose budget is used up. `blocked` is the thread below a task that needs another model, and
 * `triesLeft` how often a wrong code can still be entered. `known` is who has a domain or an address,
 * and `clash` the project and the deal of two customers.
 */
export class Refusal extends Error {
  readonly error: string;
  readonly agents: Array<string>;
  readonly people: Array<string>;
  readonly requests: Array<string>;
  readonly detail: string | undefined;
  readonly provider: string | undefined;
  readonly blocked: Blocked | undefined;
  readonly triesLeft: number | undefined;
  readonly known: KnownCustomer | undefined;
  readonly clash: Clash | undefined;

  constructor(
    error: string,
    {
      agents = [],
      people = [],
      requests = [],
      detail,
      provider,
      blocked,
      triesLeft,
      known,
      clash,
    }: Named = {},
  ) {
    super(error);
    this.error = error;
    this.agents = agents;
    this.people = people;
    this.requests = requests;
    this.detail = detail;
    this.provider = provider;
    this.blocked = blocked;
    this.triesLeft = triesLeft;
    this.known = known;
    this.clash = clash;
  }
}

interface Named {
  agents?: Array<string> | undefined;
  people?: Array<string> | undefined;
  requests?: Array<string> | undefined;
  detail?: string | undefined;
  provider?: string | undefined;
  blocked?: Blocked | undefined;
  triesLeft?: number | undefined;
  known?: KnownCustomer | undefined;
  clash?: Clash | undefined;
}

const contractBody = problem;
const authBody = z.object({ code: z.string() }).transform(({ code }) => ({ error: code }));
const refusal = z.object({ error: z.string() });

/** The agents that keep a role from being deleted, when that is why the server refused. */
export function agentsOf(error: unknown): Array<string> {
  return refusal.extend({ agents: z.array(z.string()) }).safeParse(error).data?.agents ?? [];
}

/** The teammates who cannot open a thread, or the one who has used their budget. */
export function peopleOf(error: unknown): Array<string> {
  return refusal.extend({ people: z.array(z.string()) }).safeParse(error).data?.people ?? [];
}

/** The cards that wait for a person, when that is why a thread was not settled. */
export function requestsOf(error: unknown): Array<string> {
  return refusal.extend({ requests: z.array(z.string()) }).safeParse(error).data?.requests ?? [];
}

/** What is wrong with a skill or its source, in the words of the server. */
export function detailOf(error: unknown): string | undefined {
  return refusal.extend({ detail: z.string() }).safeParse(error).data?.detail;
}

/** The provider that has used its budget, when that is why the server refused. */
export function providerOf(error: unknown): string | undefined {
  return refusal.extend({ provider: z.string() }).safeParse(error).data?.provider;
}

/** The thread below a task that needs another model, when that is why Continue was refused. */
export function blockedIn(error: unknown): Blocked | undefined {
  return problem.safeParse(error).data?.blocked;
}

/** How often the code of a computer can still be entered, when a wrong one was refused. */
export function triesLeftIn(error: unknown): number | undefined {
  return problem.safeParse(error).data?.triesLeft;
}

/** Who already has the domain or the address, when that is why the server refused. */
export function knownIn(error: unknown): KnownCustomer | undefined {
  return problem.safeParse(error).data?.known;
}

/** The project and the deal that an issue cannot both have, when that is why the server refused. */
export function clashIn(error: unknown): Clash | undefined {
  return problem.safeParse(error).data?.clash;
}

export function reasonOf(error: unknown): string | undefined {
  return refusal.safeParse(error).data?.error;
}

/** The contract's code for a failure, or undefined when the server gave no such answer. */
export function codeOf(error: unknown): ProblemCode | undefined {
  return problem.safeParse(error).data?.error;
}

/** Whether the request got no answer at all, so nobody knows if it arrived. That is how `fetch` fails. */
export const isUnanswered = (error: unknown) => error instanceof TypeError;

export function fillPath<Path extends string>(
  path: Path,
  params: Record<PathParam<Path>, string>,
): string {
  return path.replaceAll(/:(\w+)/gu, (_, name: PathParam<Path>) =>
    encodeURIComponent(params[name]),
  );
}

const TOO_MANY: { error: string } & Named = { error: "too_many_requests" };

/** Undefined for anything else, such as the page of a proxy. */
function answerIn<Output extends z.ZodType>(
  output: Output,
  body: string,
): z.output<Output> | undefined {
  try {
    return output.safeParse(JSON.parse(body)).data;
  } catch {
    return undefined;
  }
}

const reasonIn = (body: string): ({ error: string } & Named) | undefined =>
  answerIn(contractBody.or(authBody), body);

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
  const refused = reasonIn(text) ?? (response.status === 429 ? TOO_MANY : undefined);
  throw refused
    ? new Refusal(refused.error, refused)
    : new Error(`${method} ${path} answered ${response.status}`);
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

/**
 * Sends a file as it is, and says how much of it has left, from 0 to 1. `fetch` cannot say that.
 * Aborting it fails like a lost connection.
 */
export const uploadFile = (
  params: Record<PathParam<typeof endpoints.uploadFile.path>, string>,
  file: File,
  onProgress: (part: number) => void,
  signal: AbortSignal,
): Promise<ThreadFile> =>
  new Promise((resolve, reject) => {
    const { method, path, output } = endpoints.uploadFile;
    const request = new XMLHttpRequest();
    request.open(method, fillPath(path, params));
    request.setRequestHeader(FILE_NAME_HEADER, encodeURIComponent(file.name));
    request.setRequestHeader("Content-Type", "application/octet-stream");
    request.upload.addEventListener("progress", ({ loaded, total }) => {
      onProgress(total === 0 ? 0 : loaded / total);
    });
    request.addEventListener("load", () => {
      const saved = request.status === 200 ? answerIn(output, request.responseText) : undefined;
      const refused = reasonIn(request.responseText);
      if (saved) {
        resolve(saved);
      } else {
        reject(
          refused
            ? new Refusal(refused.error, refused)
            : new Error(`Uploading answered ${request.status}`),
        );
      }
    });
    for (const end of ["error", "abort"]) {
      request.addEventListener(end, () => {
        reject(new Error("The upload was cut off"));
      });
    }
    signal.addEventListener("abort", () => {
      request.abort();
    });
    if (signal.aborted) {
      reject(new Error("The upload was cut off"));
      return;
    }
    request.send(file);
  });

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
