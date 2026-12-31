import { endpoints } from "@company/shared";
import { useMutation } from "@tanstack/react-query";
import { call } from "@/lib/api/call";
import { Refusal } from "@/lib/api/refusal";

interface Wanted {
  text: string;
  instruction: string;
  /** Whether other words can stand in the place of these. */
  fits: (text: string) => boolean;
  signal: AbortSignal;
}

/** Asks for other words. It changes no page. */
export const useRewriteText = (workspaceId: string, pageId: string) =>
  useMutation({
    mutationFn: async ({ text: before, instruction, fits, signal }: Wanted) => {
      const target = { workspaceId, pageId };
      const { text } = await call(
        endpoints.rewriteText,
        target,
        { text: before, instruction },
        signal,
      );
      if (!fits(text)) {
        throw new Refusal("model_failed");
      }
      return { before, after: text.trim() };
    },
  });
