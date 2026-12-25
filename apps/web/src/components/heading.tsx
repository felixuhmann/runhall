import { useEffect, useRef } from "react";

export function useDocumentTitle(...parts: Array<string>) {
  const title = [...parts, "Runhall"].join(" · ");
  useEffect(() => {
    document.title = title;
  }, [title]);
}

/** Names the screen in the tab and takes focus when the screen appears. */
export function Heading({ title, workspace }: { title: string; workspace?: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useDocumentTitle(title, ...(workspace ? [workspace] : []));
  useEffect(() => {
    ref.current?.focus();
  }, [title]);
  return (
    <h1 ref={ref} tabIndex={-1} className="text-title wrap-anywhere">
      {title}
    </h1>
  );
}
