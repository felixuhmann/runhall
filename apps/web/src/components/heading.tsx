import { useEffect, useRef } from "react";

export function useDocumentTitle(...parts: Array<string>) {
  const title = [...parts, "Runhall"].join(" · ");
  useEffect(() => {
    document.title = title;
  }, [title]);
}

/** Names the screen in the tab and takes focus when the screen appears. Looks like its parent. */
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
  useDocumentTitle(title, ...(workspace ? [workspace] : []));
  useEffect(() => {
    ref.current?.focus();
  }, [title]);
  return (
    <h1
      ref={ref}
      tabIndex={-1}
      title={title}
      className={`min-w-0 outline-none ${isWrapping ? "wrap-anywhere" : "truncate"}`}
    >
      {title}
    </h1>
  );
}
