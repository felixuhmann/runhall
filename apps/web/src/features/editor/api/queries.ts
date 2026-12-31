import { api } from "@company/shared";
import type { CompleteInput } from "@company/shared";
import { call } from "@/lib/api/call";

/** How a text could go on. */
export const completeText = (
  target: { workspaceId: string; pageId: string },
  input: CompleteInput,
  signal: AbortSignal,
) => call(api.pages.complete, { param: target, json: input }, { signal });
