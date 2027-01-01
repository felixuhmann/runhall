import { OpenedBox } from "./opened-box.tsx";
import type { Boxes } from "./use-comment-boxes.ts";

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
        <OpenedBox {...boxes} box={box} />
      </div>
    ));
