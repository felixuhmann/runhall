const list = new Intl.ListFormat("en");
export const formatNames = (names: Iterable<string>) => list.format(names);
