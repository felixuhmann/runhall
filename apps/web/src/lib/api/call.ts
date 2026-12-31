import { endpoints, FILE_NAME_HEADER, problem } from "@company/shared";
import type { PathParam, ThreadFile } from "@company/shared";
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
