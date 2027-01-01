import { Paperclip } from "lucide-react";
import { useRef } from "react";
import { IconButton } from "@/components/common/icon-button";

export function AttachButton({
  whyNot,
  onChoose,
}: {
  whyNot: string | null;
  onChoose: (files: Array<File>) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const label = whyNot ? `Add files. ${whyNot}` : "Add files";
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        aria-label="Files to add"
        onChange={({ target }) => {
          onChoose([...(target.files ?? [])]);
          // Choosing the same file again is a change too.
          target.value = "";
        }}
      />
      <IconButton
        type="button"
        label={label}
        disabled={whyNot !== null}
        focusableWhenDisabled
        className="rounded-full text-muted-foreground"
        onClick={() => {
          input.current?.click();
        }}
      >
        <Paperclip aria-hidden />
      </IconButton>
    </>
  );
}
