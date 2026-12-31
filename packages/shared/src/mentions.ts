import type { Mention } from "./threads/conversation.ts";

const MENTION = /<(person|agent):([\dA-Fa-f]{8}(?:-[\dA-Fa-f]{4}){3}-[\dA-Fa-f]{12})>/gu;

type Kind = Mention["kind"];

/** Whom a comment names, each once. */
export function mentionedIn(body: string): Array<Mention> {
  const found = [...body.matchAll(MENTION)].map(([, kind, id = ""]) => ({
    kind: kind === "agent" ? ("agent" as const) : ("person" as const),
    id: id.toLowerCase(),
  }));
  return [...new Map(found.map((it) => [it.id, it])).values()];
}

/** A comment with something else in place of each mention, or as it is where `by` has nothing. `at` is where the mention began. */
export const replaceMentions = (
  body: string,
  by: (kind: Kind, id: string, at: number) => string | undefined,
): string =>
  body.replaceAll(
    MENTION,
    (written, kind: Kind, id: string, at: number) => by(kind, id.toLowerCase(), at) ?? written,
  );

/** What a comment says with `@Ana` in place of `<person:ID>`. An ID without a name stays. */
export const withNames = (body: string, nameOf: (id: string) => string | undefined): string =>
  replaceMentions(body, (_, id) => {
    const name = nameOf(id);
    return name === undefined ? undefined : `@${name}`;
  });
