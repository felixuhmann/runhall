const MENTION = /<person:([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})>/giu;

/** Whom a comment names, each once. */
export const mentionedIn = (body: string): Array<string> => [
  ...new Set([...body.matchAll(MENTION)].map(([, id = ""]) => id.toLowerCase())),
];

/** A comment with something else in place of each `<person:ID>`. */
export const replaceMentions = (body: string, by: (id: string) => string): string =>
  body.replaceAll(MENTION, (_, id: string) => by(id.toLowerCase()));
