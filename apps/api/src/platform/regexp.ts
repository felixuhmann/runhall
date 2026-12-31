/** For a regular expression that finds the text as it is written. */
export const literal = (text: string) => text.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`);
