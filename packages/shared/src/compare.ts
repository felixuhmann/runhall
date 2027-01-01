/** For sorting, the smaller one first. Texts go by their characters and not by an alphabet. */
export function compare<Value extends string | number>(one: Value, other: Value) {
  if (one === other) {
    return 0;
  }
  return one < other ? -1 : 1;
}
