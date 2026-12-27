import { NodeViewWrapper } from "@tiptap/react";
import type { NodeViewProps } from "@tiptap/react";
import { IssueName } from "@/components/issues/issue-name";
import { PageTitle } from "@/components/page-title";
import { useShell } from "@/hooks/use-shell";
import { attributesOf } from "./schema.ts";

/** A link to a page in the text, with the title the page has now. */
export function PageLinkView({ node }: NodeViewProps) {
  const { workspace } = useShell();
  const { pageId = "" } = attributesOf(node);
  return (
    <NodeViewWrapper as="span">
      <a data-page={pageId} href={`page:${pageId}`}>
        <PageTitle workspaceId={workspace.id} pageId={pageId} />
      </a>
    </NodeViewWrapper>
  );
}

/** A link to an issue in the text, with its title and how it stands now. */
export function IssueLinkView({ node }: NodeViewProps) {
  const { issueNumber = "" } = attributesOf(node);
  return (
    <NodeViewWrapper as="span">
      <a data-issue={issueNumber} href={`issue:${issueNumber}`}>
        <IssueName number={Number(issueNumber)} />
      </a>
    </NodeViewWrapper>
  );
}
