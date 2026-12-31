import type { ReactNode } from "react";

/** Drawing thousands takes seconds, and nobody reads that far. */
const DRAWN = 50;

/** The first of the options that fit what someone typed, and how many more there are. */
export function FirstOptions<Option>({
  options,
  children,
}: {
  options: Array<Option>;
  children: (option: Option) => ReactNode;
}) {
  const more = options.length - DRAWN;
  return (
    <>
      {options.slice(0, DRAWN).map((option) => children(option))}
      {more > 0 ? (
        <p className="px-2 py-1.5 text-xs text-muted-foreground">
          {more.toLocaleString("en")} more. Type to find them.
        </p>
      ) : null}
    </>
  );
}
