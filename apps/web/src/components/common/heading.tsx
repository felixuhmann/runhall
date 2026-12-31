import { useEffect, useRef } from "react";

/**
 * Where someone is busy: in a field or the text of a page, or in what they opened over the screen. A
 * title also changes while they write, when an agent gets another name.
 */
const BUSY =
  "input, textarea, [data-writing], [data-open]:is([role=dialog], [role=alertdialog], [role=menu])";

/**
 * Names the screen in the tab and takes focus when the screen appears. Looks like its parent. If two
 * are there, the tab shows the one that came last.
 */
export function Heading({
  title,
  workspace,
  isWrapping = false,
}: {
  title: string;
  workspace?: string | undefined;
  /** Shows a long title in full instead of cutting it off. */
  isWrapping?: boolean;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!document.activeElement?.closest(BUSY)) {
      ref.current?.focus();
    }
  }, [title]);
  return (
    <>
      <title>{[title, workspace, "Runhall"].filter(Boolean).join(" · ")}</title>
      <h1
        ref={ref}
        tabIndex={-1}
        title={title}
        className={`min-w-0 outline-none ${isWrapping ? "wrap-anywhere" : "truncate"}`}
      >
        {title}
      </h1>
    </>
  );
}
