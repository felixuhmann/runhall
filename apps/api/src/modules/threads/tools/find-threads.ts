import { wantedBy } from "../../models/wanted.service.ts";
import { namedBy, writerOf } from "../../runs/history.text.ts";
import { PASSAGE_LENGTH, snippetOf } from "../../search/snippet.rules.ts";
import { reads } from "../../tools/tool.ts";
import { findThreadsTool } from "../threads.schemas.ts";
import { COPIED } from "../threads.text.ts";

const LIST_LENGTH = 20;

export const findThreads = reads({
  setting: { title: "Find threads", about: "Looks through the threads it has access to." },
  description:
    "Finds other threads you can open, 20 at a time. With words the best match comes first, and otherwise the newest activity. Look for words, an agent, a status, a place or any of them together. status is working while agents work, waiting when a person has to answer or continue, and idle otherwise. place is active, snoozed or settled. words finds messages by their words and their meaning, as search_pages does with pages. found is the message that fits best, with its position. Use it when someone refers to earlier work. For the next 20, call it again with the same input and before set to next.",
  input: findThreadsTool.input,
  run: async ({ runtime, job: { conversationId }, inRecords }, { words, ...input }) => {
    const wanted = words === undefined ? null : await wantedBy(runtime, words);
    return inRecords(async ({ records: { search, actors } }) => {
      const found = await search.threadsFrom(conversationId, input, wanted, LIST_LENGTH + 1);
      const names = await actors.names(found.flatMap(({ hit }) => namedBy(hit?.copied)));
      const threads = found
        .slice(0, LIST_LENGTH)
        .map(({ id, title, agent, status, place, at, handedOverBy, hit }) => ({
          id,
          title,
          agent: { id: agent.id, name: agent.name },
          status,
          place,
          lastActivity: at.toISOString(),
          ...(handedOverBy && { handedOverBy }),
          ...(hit && {
            found: {
              position: hit.position,
              text: snippetOf(hit.text, hit.found, PASSAGE_LENGTH)
                .map(({ text }) => text)
                .join(""),
              ...(hit.copied && { by: writerOf(hit.copied, names), history: COPIED }),
            },
          }),
        }));
      const last = found.length > LIST_LENGTH ? found[LIST_LENGTH - 1] : undefined;
      return {
        threads,
        ...(last && {
          next: wanted
            ? {
                skip:
                  LIST_LENGTH + (input.before && "skip" in input.before ? input.before.skip : 0),
              }
            : { at: last.at.toISOString(), id: last.id },
        }),
      };
    });
  },
});
