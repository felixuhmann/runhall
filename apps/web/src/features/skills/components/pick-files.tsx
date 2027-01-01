import type { LucideIcon } from "lucide-react";
import { useRef } from "react";
import { Button } from "@/components/ui/button";

/** Lets a person choose files from their computer, or a whole folder. */
export function PickFiles({
  icon: Icon,
  label,
  isFolder = false,
  accept,
  onPick,
}: {
  icon: LucideIcon;
  label: string;
  isFolder?: boolean;
  accept?: string;
  onPick: (files: Array<File>) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()}>
        <Icon aria-hidden data-icon="inline-start" />
        {label}
      </Button>
      <input
        ref={input}
        type="file"
        hidden
        multiple
        aria-label={label}
        accept={accept}
        webkitdirectory={isFolder ? "" : undefined}
        onChange={({ target }) => {
          const files = [...(target.files ?? [])];
          // Choosing the same file again counts too.
          target.value = "";
          if (files.length > 0) {
            onPick(files);
          }
        }}
      />
    </>
  );
}
