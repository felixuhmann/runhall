import { PICTURE_TOOLS } from "../computers/browser.text.ts";
import { photo } from "./pictures.schemas.ts";
import type { Seen } from "./pictures.schemas.ts";
import type { Saved } from "./runs.schemas.ts";

export const takesPicture = (tool: string): tool is keyof typeof PICTURE_TOOLS =>
  Object.hasOwn(PICTURE_TOOLS, tool);

/** The pictures that these calls took of the screen of the agent's computer. */
export const picturesOf = (
  results: Array<{ toolCallId: string; tool: string; output: unknown }>,
): Array<Seen> =>
  results.flatMap(({ toolCallId: callId, tool, output }) => {
    const { picture } = (takesPicture(tool) && photo.safeParse(output).data) || {};
    return picture ? [{ callId, tool, fileId: picture.id }] : [];
  });

/**
 * Those that the model of the last step had not seen. An approval can finish on a later run. On a device
 * a step can come before its model has looked at a picture, and a new turn has lost the session with
 * it. So there it is at least the newest one of the run.
 */
export function newPictures(own: Array<Saved>, onDevice: boolean): Array<Seen> {
  const after = (from: number) =>
    picturesOf(
      own.flatMap(({ position, event }) =>
        position > from && (event.kind === "result" || event.kind === "made")
          ? [event.content]
          : [],
      ),
    );
  const last = own.findLast(({ event }) => event.kind === "step")?.event;
  const unseen = after(last?.kind === "step" ? last.content.seen : -1);
  return unseen.length > 0 || !onDevice ? unseen : after(-1).slice(-1);
}
