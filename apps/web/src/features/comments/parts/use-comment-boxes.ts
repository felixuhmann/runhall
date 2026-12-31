import { useRef, useState } from "react";
import type { Boxes, OpenBox } from "@/features/comments/parts/comments";

/** The boxes that are open in an activity, and its heading, which takes the focus of what is gone. */
export function useCommentBoxes(shared: Pick<Boxes, "place" | "drafts" | "saveText">) {
  const [open, setOpen] = useState<Array<OpenBox>>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const boxes: Boxes = {
    ...shared,
    open,
    setOpen,
    onDeleted: () => {
      heading.current?.focus();
    },
  };
  return { boxes, heading };
}
