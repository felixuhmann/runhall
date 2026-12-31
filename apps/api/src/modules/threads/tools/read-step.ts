import { connectedResult } from "../../connections/connected-tools.text.ts";
import { transcript } from "../../runs/compaction.text.ts";
import { paired } from "../../runs/history.rules.ts";
import { partOf } from "../../tools/results.text.ts";
import { reads } from "../../tools/tool.ts";
import { readStepTool } from "../threads.schemas.ts";

export const readStep = reads({
  setting: null,
  description:
    "Returns an earlier step of this conversation as it was, by its number. Use it when a summary has replaced the step and you need its exact words. Give toolCallId for the saved reply from a connected tool.",
  input: readStepTool.input,
  run: async ({ job: { conversationId }, inRecords }, { step, from, toolCallId }) => {
    return inRecords(async ({ records: { events } }) => {
      const event = await events.find(conversationId, step);
      if (event?.kind !== "step") {
        return "There is no step with this number.";
      }
      const results = await events.resultsOf(conversationId, step);
      if (toolCallId !== undefined) {
        for (const result of results) {
          if (result.toolCallId === toolCallId && "output" in result) {
            const reply = connectedResult.safeParse(result.output).data;
            if (reply) {
              return partOf(reply.text, from);
            }
          }
        }
        return "No connected tool reply has that ID in this step.";
      }
      const messages = paired(event.content.messages, results);
      return partOf(transcript(messages.map((message) => ({ ...message, position: step }))), from);
    });
  },
});
