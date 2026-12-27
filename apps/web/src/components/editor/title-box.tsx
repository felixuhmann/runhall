import { useRef } from "react";
import type { Ref } from "react";
import { NEW_PAGE_TITLE } from "@/lib/pages";

/** Grows with its words. Escape gives back the title that was there before. */
export function TitleBox({
  ref,
  value,
  onChange,
  onDone,
}: {
  ref: Ref<HTMLTextAreaElement>;
  value: string;
  onChange: (value: string) => void;
  onDone: () => void;
}) {
  const before = useRef(value);
  return (
    <div className="grid text-3xl font-semibold tracking-tight wrap-anywhere">
      <span aria-hidden className="invisible col-start-1 row-start-1 whitespace-pre-wrap">
        {value || NEW_PAGE_TITLE}{" "}
      </span>
      <textarea
        ref={ref}
        rows={1}
        aria-label="Title"
        placeholder={NEW_PAGE_TITLE}
        value={value}
        className="col-start-1 row-start-1 resize-none overflow-hidden bg-transparent outline-none placeholder:text-muted-foreground/50"
        onFocus={() => {
          before.current = value;
        }}
        onBlur={() => {
          if (!value.trim() && before.current) {
            onChange(before.current);
          }
        }}
        onChange={({ target }) => {
          onChange(target.value.replaceAll(/\s*\n\s*/gu, " "));
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) {
            return;
          }
          if (event.key === "Enter") {
            event.preventDefault();
            onDone();
          }
          if (event.key === "Escape" && value !== before.current) {
            onChange(before.current);
          }
        }}
      />
    </div>
  );
}
