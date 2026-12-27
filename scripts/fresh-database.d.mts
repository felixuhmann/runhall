// What the browser tests use of it.
export function databaseUrl(name: string): string;
export function runSql(
  url: string,
  ...statements: Array<string | { text: string; values: Array<unknown> }>
): Promise<Array<unknown>>;
