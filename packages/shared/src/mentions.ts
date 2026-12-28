const MENTION = /<(person):([\dA-Fa-f]{8}(?:-[\dA-Fa-f]{4}){3}-[\dA-Fa-f]{12})>/gu;

/** Whom a comment names, each once. */
export const mentionedIn = (body: string): Array<string> => [
  ...new Set([...body.matchAll(MENTION)].map(([, , id = ""]) => id.toLowerCase())),
];

/** A comment with something else in place of each `<person:ID>`, or as it is where `by` has nothing. */
export const replaceMentions = (
  body: string,
  by: (kind: "person", id: string) => string | undefined,
): string =>
  body.replaceAll(
    MENTION,
    (written, kind: "person", id: string) => by(kind, id.toLowerCase()) ?? written,
  );

/** What a comment says with `@Ana` in place of `<person:ID>`. An ID without a name stays. */
export const withNames = (body: string, nameOf: (id: string) => string | undefined): string =>
  replaceMentions(body, (_, id) => {
    const name = nameOf(id);
    return name === undefined ? undefined : `@${name}`;
  });
