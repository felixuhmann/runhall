import { loggedKindName, salesRef, withNames } from "@company/shared";
import type { activityLine, LoggedLine, SalesRef, WrittenLine } from "@company/shared";
import { z } from "zod";
import { PART_LENGTH } from "../../platform/text-part.ts";
import { inOrder } from "./sales-activity.rules.ts";

const toldLine = z.object({
  /** Only of what someone wrote. */
  id: z.string().optional(),
  at: z.string(),
  by: z.string(),
  what: z.string(),
  /** When a call, meeting or email took place. */
  day: z.string().optional(),
  text: z.string().optional(),
  /** The comment that it answers. */
  replyTo: z.string().optional(),
  /** Only when it is about something else than what was read. */
  about: salesRef.optional(),
});
export type ToldLine = z.infer<typeof toldLine>;
export const toldActivity = {
  /** The newest first. */
  activity: z.array(toldLine),
  moreActivity: z.string().optional(),
};
export const olderActivity = z.int().min(0).optional();

type Common = z.infer<typeof activityLine>;
type Line = Common & { kind: string };
const isWritten = (line: Line): line is WrittenLine =>
  line.kind === "comment" || line.kind === "logged";

export const loggedWith = (what: LoggedLine["what"], names: Array<string>) =>
  names.length > 0 ? `${loggedKindName[what]} with ${names.join(", ")}` : loggedKindName[what];

const textOf = ({ body, mentions }: Pick<WrittenLine, "body" | "mentions">) =>
  withNames(body ?? "", (id) => mentions.find((it) => it.id === id)?.name);

/** One line as an agent reads it, and those of the replies below it. `say` puts a change into words. */
export function toldOf<Change extends Line>(
  line: Change | WrittenLine,
  say: (change: Change) => string,
  about?: SalesRef,
): Array<ToldLine> {
  const common = (it: Common) => ({ at: it.at, by: it.by.name, ...(about && { about }) });
  if (!isWritten(line)) {
    return [{ ...common(line), what: say(line) }];
  }
  if (line.kind === "logged") {
    const { id, what, day, contacts } = line;
    const names = contacts.map(({ name }) => name);
    return [{ id, ...common(line), what: loggedWith(what, names), day, text: textOf(line) }];
  }
  return [line, ...line.replies].flatMap((comment) =>
    comment.body === null
      ? []
      : [
          {
            id: comment.id,
            ...common(comment),
            what: "Comment",
            text: textOf(comment),
            ...(comment.id !== line.id && { replyTo: line.id }),
          },
        ],
  );
}

const LINES = 30;
/** The newest of the first `until` lines that fit into one part, and how to get those before them. */
export function newestOf(lines: Array<ToldLine>, timeZone: string, until?: number) {
  const known = inOrder(
    lines.map((line) => ({ ...line, kind: "told" })),
    timeZone,
  ).slice(0, until);
  const activity: Array<ToldLine> = [];
  let left = PART_LENGTH;
  for (const { kind: _, ...line } of known.slice(-LINES).toReversed()) {
    const { length } = line.text ?? "";
    if (activity.length > 0 && length > left) {
      break;
    }
    left -= length;
    activity.push(line);
  }
  const older = known.length - activity.length;
  return {
    activity,
    ...(older > 0 && {
      moreActivity: `Older activity that is not here: ${older}. Read it with olderActivity: ${older}.`,
    }),
  };
}

export const activityInWords = (
  activity: Array<ToldLine>,
  { escaped, oneLine }: Record<"escaped" | "oneLine", (text: string) => string>,
) =>
  activity
    .map(({ at, by, what, day, text, about }) =>
      escaped(
        [
          `${day ?? at.slice(0, 10)} ${by}`,
          ...(about ? [about.name] : []),
          text ? `${what}: ${oneLine(text)}` : what,
        ].join(": "),
      ),
    )
    .join("\n");
