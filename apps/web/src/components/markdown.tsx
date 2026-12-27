import { useMemo } from "react";
import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import type { Components } from "react-markdown";
import { Link } from "react-router";
import remarkGfm from "remark-gfm";
import { Boundary } from "@/components/boundary";
import { IssueName } from "@/components/issues/issue-name";
import { PageTitle } from "@/components/page-title";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { remarkCallouts } from "@/lib/callouts";
import { issuePath, linkedIssue } from "@/lib/issues";
import { isQuickToRender, limitDepth } from "@/lib/markdown-cost";
import { isOutside, linkedPageId, pagePath } from "@/lib/pages";

function OutsideLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

const componentsFor = (workspaceId: string): Components => ({
  a: ({ href = "", children }) => {
    const pageId = linkedPageId(href);
    if (pageId) {
      return (
        <Link to={pagePath(workspaceId, pageId)}>
          {children === href ? <PageTitle workspaceId={workspaceId} pageId={pageId} /> : children}
        </Link>
      );
    }
    const number = linkedIssue(href);
    if (number !== undefined) {
      return (
        <Link to={issuePath(workspaceId, number, "all")}>
          {children === href ? <IssueName number={number} /> : children}
        </Link>
      );
    }
    return isOutside(href) ? <OutsideLink href={href}>{children}</OutsideLink> : children;
  },
  img: ({ src, alt }) =>
    typeof src === "string" && isOutside(src) ? (
      <OutsideLink href={src}>Image: {alt || src}</OutsideLink>
    ) : (
      alt
    ),
  h1: "h2",
  h2: "h3",
  h3: "h4",
  h4: "h5",
  h5: "h6",
  table: ({ children }) => (
    <div className="typeset-scroll wrap-normal">
      <table>{children}</table>
    </div>
  ),
});

/**
 * What a page says. HTML in the text shows as text. An image becomes a link, because loading it
 * would tell its host who reads the page. Headings start below the title of the page.
 */
export function Markdown({ workspaceId, text }: { workspaceId: string; text: string }) {
  const components = useMemo(() => componentsFor(workspaceId), [workspaceId]);
  const isQuick = useMemo(() => isQuickToRender(text), [text]);
  if (!isQuick) {
    return <AsWritten text={text} />;
  }
  return (
    <Boundary resetKey={text} fallback={() => <AsWritten text={text} />}>
      <div className="typeset min-w-0 wrap-anywhere">
        <ReactMarkdown
          remarkPlugins={[remarkGfm, remarkCallouts]}
          rehypePlugins={[limitDepth]}
          // The components above decide what each address may do.
          urlTransform={(address) => address}
          components={components}
        >
          {text}
        </ReactMarkdown>
      </div>
    </Boundary>
  );
}

/** For text that would freeze or crash the browser as Markdown. */
function AsWritten({ text }: { text: string }) {
  return (
    <>
      <Alert role="note">
        <AlertDescription>
          The formatting of this text is too complex to show, so it appears as it was written.
        </AlertDescription>
      </Alert>
      <p className="whitespace-pre-wrap wrap-anywhere">{text}</p>
    </>
  );
}
