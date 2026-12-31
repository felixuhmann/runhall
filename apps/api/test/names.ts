const ID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gu;
const TIME = /\d{4}-\d\d-\d\dT[\d:.]+Z/gu;
const DAY_MS = 24 * 60 * 60_000;

const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);

/**
 * Puts names in place of what is new in every run of a test, so that a snapshot can hold the rest.
 * An ID without a name gets a number and keeps it, so two places with the same ID still show that. Of
 * days and times it takes only those of now. Any other one is a value, which a snapshot has to show.
 */
export function renaming(names: Map<string, string>) {
  const begun = Date.now();
  let unnamed = 0;
  return (text: string) => {
    const now = Date.now();
    return text
      .replaceAll(ID, (id) => {
        const name = names.get(id) ?? `new ${++unnamed}`;
        names.set(id, name);
        return `<${name}>`;
      })
      .replaceAll(TIME, (time) => (Math.abs(Date.parse(time) - now) < DAY_MS ? "<now>" : time))
      .replaceAll(dayOf(begun), "<today>")
      .replaceAll(dayOf(now), "<today>");
  };
}
