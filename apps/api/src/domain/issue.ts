/** What stands before the numbers of a new workspace: the first letters of its name. */
export function prefixFor(name: string): string {
  const letters = name
    .replaceAll(/[^A-Za-z]/gu, "")
    .slice(0, 3)
    .toUpperCase();
  return letters.length < 2 ? "ISS" : letters;
}
