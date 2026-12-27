import type { ModelMessage } from "ai";

export function withoutReasoning(message: ModelMessage): ModelMessage {
  if (message.role !== "assistant" || typeof message.content === "string") {
    return message;
  }
  return {
    role: "assistant",
    content: message.content
      .filter(({ type }) => type !== "reasoning" && type !== "reasoning-file")
      // Thought signatures and the like travel in the options of a part.
      .map((part) => ("providerOptions" in part ? { ...part, providerOptions: {} } : part)),
  };
}
