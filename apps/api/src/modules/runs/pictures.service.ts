import { DEVICE_ENVELOPE, DEVICE_MESSAGE_LIMIT } from "@company/shared";
import type { ToDevice, TurnPicture } from "@company/shared";
import type { FilePart, TextPart } from "ai";
import type { Runtime } from "../../app/runtime.ts";
import type { Reader } from "../../database/actors.ts";
import { enterAs } from "../../database/gate.ts";
import type { DeviceOfKey } from "../devices/devices.service.ts";
import type { SavedNews, SavedPicture } from "../devices/turns.schemas.ts";
import type { Placed } from "./context.rules.ts";
import type { Seen } from "./pictures.schemas.ts";
import { about } from "./pictures.text.ts";

/**
 * Only views since the last answer go on the wire. Neither the event log nor the summary contains
 * image bytes.
 */
export async function pictureFor(
  runtime: Runtime,
  reader: Reader,
  workspaceId: string,
  pictures: Array<Seen>,
  position: number,
): Promise<Placed | null> {
  if (pictures.length === 0) {
    return null;
  }
  return enterAs(runtime.database, workspaceId, reader, async ({ records }) => {
    const content: Array<TextPart | FilePart> = [];
    for (const { fileId, tool } of pictures) {
      const image = await records.files.content(fileId);
      if (image) {
        content.push(
          { type: "text", text: about(tool) },
          { type: "file", data: image, mediaType: "image/jpeg" },
        );
      }
    }
    return content.length ? { role: "user" as const, position, content } : null;
  });
}

/** Room for the words beside a picture. */
const WORDS = 200;

/**
 * Puts the pictures into what goes to a device, for its person. The newest that fit into one message go
 * along whole. One line stands for all others, and has its room in the envelope.
 */
export async function withPictures(
  { database }: Pick<Runtime, "database">,
  { workspaceId, userId }: DeviceOfKey,
  news: SavedNews,
): Promise<ToDevice> {
  const { turnId } = news;
  const show = async (pictures: Array<SavedPicture>, rest: object): Promise<Array<TurnPicture>> => {
    let room = DEVICE_MESSAGE_LIMIT - DEVICE_ENVELOPE - Buffer.byteLength(JSON.stringify(rest));
    const shown: Array<TurnPicture> = [];
    for (const { tool, fileId } of pictures.toReversed()) {
      const content = await database.inWorkspace({ workspaceId, userId }, ({ turns }) =>
        turns.picture(turnId, fileId),
      );
      if (!content) {
        continue;
      }
      const jpeg = Buffer.from(content).toString("base64");
      room -= jpeg.length + WORDS;
      if (room < 0) {
        break;
      }
      shown.unshift({ about: about(tool), jpeg });
    }
    const missing = pictures.length - shown.length;
    return missing === 0
      ? shown
      : [
          {
            about: `Pictures that are missing here: ${missing}. Look again if you need them.`,
            jpeg: null,
          },
          ...shown,
        ];
  };
  if (news.type === "begin") {
    const { pictures, ...begin } = news.begin;
    return { ...news, begin: { ...begin, pictures: await show(pictures, begin) } };
  }
  if (news.type === "stop") {
    return news;
  }
  const { result, ...rest } = news;
  if (!("picture" in result)) {
    return { ...rest, result };
  }
  const { picture, ...output } = result;
  const [shown = null] = picture ? await show([picture], output) : [];
  return { ...rest, result: { ...output, picture: shown } };
}
