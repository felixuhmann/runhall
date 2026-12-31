import { Box } from "@/features/comments/parts/comments";
import type { Boxes } from "@/features/comments/parts/comments";

/** The open boxes of comments that are gone. Their author can still copy what they wrote. */
export const DeletedBoxes = ({
  boxes,
  known,
}: {
  boxes: Boxes;
  /** The comments that are still there. */
  known: ReadonlySet<string>;
}) =>
  boxes.open
    .filter(({ comment }) => !known.has(comment.id))
    .map((box) => (
      <div key={`${box.kind} ${box.comment.id}`} className="grid gap-2 text-sm">
        <p className="text-muted-foreground">Comment deleted</p>
        <Box {...boxes} box={box} />
      </div>
    ));
