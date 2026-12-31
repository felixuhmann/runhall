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

export const change = <Value extends z.ZodType>(value: Value) =>
  z.object({ from: value, to: value });
