import { useQuery } from "@tanstack/react-query";
import type { ClipboardEvent, DragEvent } from "react";
import type { Uploads } from "@/features/chat/hooks/use-uploads";
import { computerQuery } from "@/features/computers/api/queries";
import { useShell } from "@/hooks/use-shell";

/** Files that someone drops or pastes into a message, and why none can be added. */
export function useAddedFiles(agentId: string, uploads: Uploads, isLocked: boolean) {
  const whyNot = useWhyNoFiles(agentId);
  const add = ({ files }: DataTransfer) => {
    if (isLocked) {
      uploads.refuse("Your message is on its way. Add files to the next one.");
    } else if (whyNot) {
      uploads.refuse(whyNot);
    } else {
      uploads.add([...files]);
    }
  };
  return {
    whyNot,
    onDragOver: (event: DragEvent) => {
      if (event.dataTransfer.types.includes("Files")) {
        // Without this, nothing can be dropped here and the browser opens the file.
        event.preventDefault();
      }
    },
    onDrop: (event: DragEvent) => {
      if (event.dataTransfer.files.length > 0) {
        event.preventDefault();
        add(event.dataTransfer);
      }
    },
    onPaste: (event: ClipboardEvent) => {
      // A table from a spreadsheet comes as text and as a picture of it.
      if (event.clipboardData.files.length > 0 && !event.clipboardData.getData("text/plain")) {
        event.preventDefault();
        add(event.clipboardData);
      }
    },
  };
}

/** Null when files can be added. */
function useWhyNoFiles(agentId: string): string | null {
  const { workspace } = useShell();
  const { data } = useQuery(computerQuery(workspace.id, agentId));
  if (!data) {
    return "It is not known yet whether this agent can open files. Try again in a moment.";
  }
  return data.state === "unavailable"
    ? "Agents cannot open files here, because this server has no computers for them."
    : null;
}
