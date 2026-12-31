/** Messages can quote query values, addresses and links, so only the code and stack are kept. */
export function logFailure(what: string, error: unknown) {
  const { name, code, stack }: { name?: unknown; code?: unknown; stack?: unknown } =
    typeof error === "object" && error !== null ? error : { name: typeof error };
  const frames =
    typeof stack === "string"
      ? stack.split("\n").filter((line) => line.startsWith("    at "))
      : undefined;
  console.error(what, { name, code, frames });
}
