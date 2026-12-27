/** Those with this name or, when nobody has it, those with this first name. */
export function peopleCalled<Person extends { name: string }>(
  people: Array<Person>,
  given: string,
): Array<Person> {
  const wanted = given.trim().toLowerCase();
  const exact = people.filter(({ name }) => name.toLowerCase() === wanted);
  return exact.length > 0
    ? exact
    : people.filter(({ name }) => name.toLowerCase().split(/\s+/u)[0] === wanted);
}
