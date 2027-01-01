import { useQuery } from "@tanstack/react-query";
import { Paperclip } from "lucide-react";
import { useRef } from "react";
import { IconButton } from "@/components/common/icon-button";
import { computerQuery } from "@/features/computers/api/queries";
import { useShell } from "@/hooks/use-shell";

/** Null when files can be added. */
export function useWhyNoFiles(agentId: string): string | null {
  const { workspace } = useShell();
  const { data } = useQuery(computerQuery(workspace.id, agentId));
  if (!data) {
    return "It is not known yet whether this agent can open files. Try again in a moment.";
  }
  return data.state === "unavailable"
    ? "Agents cannot open files here, because this server has no computers for them."
    : null;
}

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
