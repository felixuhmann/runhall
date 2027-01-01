import type { IssueComment } from "@company/shared";
import { useRef, useState } from "react";
import type { CommentPlace } from "@/features/comments/api/mutations";
import type { CommentDrafts } from "@/features/comments/model/comments";
import type { SaveText } from "./comment-box.tsx";

/** A box that someone opened below a comment or in its place. */
export interface OpenBox {
  kind: "reply" | "edit";
  /** As it was when they opened the box. */
  comment: IssueComment;
}

/** What each comment needs to know about the boxes. */
export interface Boxes {
  place: CommentPlace;
  drafts: CommentDrafts;
  saveText: SaveText;
  open: Array<OpenBox>;
  setOpen: (change: (open: Array<OpenBox>) => Array<OpenBox>) => void;
  /** Takes the focus of a comment that is gone. */
  onDeleted: () => void;
}

export const isSameBox = (one: OpenBox, other: OpenBox) =>
  one.kind === other.kind && one.comment.id === other.comment.id;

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
