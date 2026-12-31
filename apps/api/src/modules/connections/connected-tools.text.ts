import { connectedChange } from "@company/shared";
import { z } from "zod";
import { partOf } from "../../platform/text-part.ts";

export const connectedResult = connectedChange.extend({ text: z.string() });

/** Store the complete receipt once. The model pages through it without making the call again. */
export function forModel({
  output,
  step,
  toolCallId,
}: {
  output: z.core.util.JSONType;
  step: number;
  toolCallId: string;
}) {
  const receipt = connectedResult.safeParse(output).data;
  if (!receipt) {
    return output;
  }
  const { text, more } = partOf(receipt.text);
  if (!more) {
    return output;
  }
  return {
    ...receipt,
    text,
    more:
      more +
      " Use read_step with step " +
      step +
      " and toolCallId " +
      toolCallId +
      ". Do not make the call again.",
  };
}
