import { z } from "zod";
import type { Processes } from "../../system/processes.ts";
import type { HarnessTurn, Step } from "../harness.ts";
import { outputText } from "../history.ts";
import { jpegUrl, pictureParts } from "../pictures.ts";
import type { AppServer, Heard } from "./app-server.ts";
import { toolAsks } from "./events.ts";
import type { Item } from "./items.ts";
import type { Transcript, Words } from "./transcript.ts";

/** A turn as Codex counts it. The IDs are empty until Codex gave them. */
export interface CodexTurn {
  threadId: string;
  id: string;
  /** Codex is done with it. */
  isOver: boolean;
}

/** What a call needs of its turn. */
export interface Around {
  io: HarnessTurn;
  server: AppServer;
  processes: Processes;
  transcript: Transcript;
  folder: string;
  turn: CodexTurn;
  /** Comes when Runhall closes the turn. */
  closing: Promise<null>;
  /** Whether Runhall ended the turn. Codex then hears nothing any more. */
  isEnded: () => boolean;
  /**
   * Comes before all that Codex gets, because it then asks OpenAI. Ends the turn when its account is
   * not signed in here any more or may not be used in the background.
   */
  checkSignIn: () => Promise<void>;
}

/** A call from its start until Runhall knows what came of it. */
export interface Call {
  its: Item;
  /** What the model had written before it. */
  words: Words;
  /** The question of Codex about it: for a tool of Runhall the call itself. */
  asks: PromiseWithResolvers<Heard>;
  hasAsked: boolean;
  /** Null when the turn is over before the call. */
  end: PromiseWithResolvers<Item | null>;
}

export const idOf = ({ id }: Heard) => z.union([z.string(), z.number()]).parse(id);

/** Runhall gets the call, with the words before it. */
export function sendCall(
  { io, transcript }: Pick<Around, "io" | "transcript">,
  { words }: Call,
  call: Step["calls"][number],
) {
  transcript.callSent();
  io.step({ ...words, calls: [call], isLast: false, session: null });
}

/** A call of a tool of Runhall. */
export async function takeOurs(
  call: Call,
  { io, server, transcript, closing, checkSignIn }: Around,
) {
  const heard = await Promise.race([call.asks.promise, call.end.promise]);
  if (!heard || !("method" in heard) || io.closing.aborted) {
    // Codex found its input wrong, or Runhall takes no more.
    transcript.dropCall(call.words);
    return;
  }
  const { callId, tool, arguments: input } = toolAsks.parse(heard.params);
  sendCall({ io, transcript }, call, { callId, of: "runhall", tool, input });
  const result = await Promise.race([io.result(callId), closing]);
  if (!result) {
    return;
  }
  const found = outputText(result.output);
  await checkSignIn();
  server.reply(idOf(heard), {
    contentItems: [
      { type: "inputText", text: found },
      ...pictureParts<object>(result.picture ? [result.picture] : [], {
        text: (its) => ({ type: "inputText", text: its }),
        picture: (jpeg) => ({ type: "inputImage", imageUrl: jpegUrl(jpeg) }),
      }),
    ],
    success: true,
  });
}
