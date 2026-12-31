const link = /\bpage:([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\b/giu;

/** The pages a text links to, in the order it first names them. */
export const linkedPageIds = (body: string): Array<string> => [
  ...new Set(Array.from(body.matchAll(link), ([, id = ""]) => id.toLowerCase())),
];
