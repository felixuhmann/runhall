import { z } from "zod";

export const storableText = (text: string) => text.replaceAll("\0", "").toWellFormed();

/** PostgreSQL stores neither NUL nor halves of characters, and a model or a program can send both. */
export const storable = (content: object) =>
  z.record(z.string(), z.json()).parse(
    JSON.parse(
      JSON.stringify(content, (_, part: unknown) => {
        if (typeof part === "string") {
          return storableText(part);
        }
        return typeof part === "object" && part !== null && !Array.isArray(part)
          ? Object.fromEntries(
              Object.entries(part).map(([name, value]) => [storableText(name), value]),
            )
          : part;
      }),
    ),
  );

/** Whether PostgreSQL keeps it as it is, for what must not be changed to fit. */
export function isStorable(content: object) {
  let fits = true;
  JSON.stringify(content, (name, part: unknown) => {
    fits &&= [name, part].every((it) => typeof it !== "string" || storableText(it) === it);
    return part;
  });
  return fits;
}

export const change = <Value extends z.ZodType>(value: Value) =>
  z.object({ from: value, to: value });
