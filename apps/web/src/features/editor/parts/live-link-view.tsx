import { NodeViewWrapper } from "@tiptap/react";
import type { NodeViewProps } from "@tiptap/react";
import { addressOf } from "@/features/editor/model/live-links";
import { targetIn } from "@/features/editor/model/schema";
import { LiveName } from "@/features/editor/parts/live-name";

/** A link in the text that shows what its target is called now. */
export function LiveLinkView({ node }: NodeViewProps) {
  const target = targetIn(node);
  return (
    <NodeViewWrapper as="span">
      {target ? (
        <a data-live="" href={addressOf(target)}>
          <LiveName target={target} />
        </a>
      ) : null}
    </NodeViewWrapper>
  );
}
