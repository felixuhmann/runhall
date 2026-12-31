/** Where one stands among all of a list, and which are beside it. */
export function placeAmong<Id>(ids: Array<Id>, id: Id) {
  const index = ids.indexOf(id);
  return index === -1
    ? null
    : { position: index + 1, count: ids.length, previous: ids[index - 1], next: ids[index + 1] };
}
