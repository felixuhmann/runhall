/** Reads a number field, where empty means none. */
export const numberOrNull = (value: string | number | null) =>
  value === null || value === "" ? null : Number(value);
