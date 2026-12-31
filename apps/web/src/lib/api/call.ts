import { api, FILE_NAME_HEADER, problem } from "@company/shared";
import type { Contract, PathParam, ThreadFile } from "@company/shared";
import { z } from "zod";
import type { Named } from "./refusal.ts";
import { Refusal } from "./refusal.ts";

interface Endpoint<Path extends string, Input extends z.ZodType, Output extends z.ZodType> {
  method: string;
  path: Path;
  input: Input;
  output: Output;
}

const contractBody = problem;
const authBody = z.object({ code: z.string() }).transform(({ code }) => ({ error: code }));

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

export async function send<Output extends z.ZodType>(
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

type Slot = "param" | "json";
/** Exactly what the contract has a schema for. */
type Request<C extends Contract> = {
  [Key in Slot as C[Key] extends z.ZodType ? Key : never]: z.input<Extract<C[Key], z.ZodType>>;
} & { [Key in Slot as C[Key] extends z.ZodType ? never : Key]?: never };

interface Options {
  signal?: AbortSignal | undefined;
  /** For a window that closes. The browser still delivers the request, up to 64 KiB. */
  keepalive?: boolean | undefined;
}
type Answering = Contract & { response: z.ZodType };

export function call<C extends Answering>(
  contract: C,
  request: Request<C>,
  options?: Options,
): Promise<z.output<C["response"]>>;
/** For areas whose endpoints are not in `api` yet. It goes with the last of them, and so does the overload. */
export function call<Path extends string, Input extends z.ZodType, Output extends z.ZodType>(
  endpoint: Endpoint<Path, Input, Output>,
  params: Record<PathParam<Path>, string>,
  input: z.input<Input>,
  signal?: AbortSignal,
  keepalive?: boolean,
): Promise<z.output<Output>>;
// It is async so that a value that fits no address rejects like every other failure.
export async function call(
  { method, path, ...schemas }: Answering | Endpoint<string, z.ZodType, z.ZodType>,
  request: { param?: Record<string, string>; json?: unknown },
  second?: unknown,
  signal?: AbortSignal,
  keepalive?: boolean,
) {
  if ("output" in schemas) {
    const params = z.record(z.string(), z.string()).parse(request);
    const options = { signal: signal ?? null, keepalive: keepalive ?? false };
    return send(method, fillPath<string>(path, params), second, schemas.output, options);
  }
  const { param = {}, json = null } = request;
  const options: Options = second ?? {};
  return send(method, fillPath<string>(path, param), json, schemas.response, {
    signal: options.signal ?? null,
    keepalive: options.keepalive ?? false,
  });
}

/**
 * Sends a file as it is, and says how much of it has left, from 0 to 1. `fetch` cannot say that.
 * Aborting it fails like a lost connection.
 */
export const uploadFile = (
  params: Record<PathParam<typeof api.files.upload.path>, string>,
  file: File,
  onProgress: (part: number) => void,
  signal: AbortSignal,
): Promise<ThreadFile> =>
  new Promise((resolve, reject) => {
    const { method, path, response } = api.files.upload;
    const request = new XMLHttpRequest();
    request.open(method, fillPath(path, params));
    request.setRequestHeader(FILE_NAME_HEADER, encodeURIComponent(file.name));
    request.setRequestHeader("Content-Type", "application/octet-stream");
    request.upload.addEventListener("progress", ({ loaded, total }) => {
      onProgress(total === 0 ? 0 : loaded / total);
    });
    request.addEventListener("load", () => {
      const saved = request.status === 200 ? answerIn(response, request.responseText) : undefined;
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
