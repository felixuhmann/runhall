export const PART_LENGTH = 20_000;

export function partOf(text: string, from = 0) {
  const limit = from + PART_LENGTH;
  // A character of two units that begins in the last place comes whole with the next part.
  const end = (text.codePointAt(limit - 1) ?? 0) > 0xff_ff ? limit - 1 : limit;
  return {
    // A model can ask to begin inside such a character, and PostgreSQL cannot store half of one.
    text: text.slice(from, end).toWellFormed(),
    ...(end < text.length && {
      more: `The text has ${text.length} characters. Read on with from: ${end}.`,
    }),
  };
}
