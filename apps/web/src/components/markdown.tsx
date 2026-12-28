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
import type { Named } from "@/lib/comments";
import { isOutside, linkedPageId, pagePath } from "@/lib/pages";

function OutsideLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

/** For text that is shown as it was written, such as code. */
const withNames = (text: string, people: Array<Named>) =>
  people.reduce(
    (named, { userId, name }) => named.replaceAll(`<person:${userId}>`, () => `@${name}`),
    text,
  );

const componentsFor = (workspaceId: string, people: Array<Named>): Components => ({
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
        <Link to={issuePath(workspaceId, number, { view: "all" })}>
          {children === href ? <IssueName number={number} /> : children}
        </Link>
      );
    }
    const person = people.find(({ userId }) => href === `person:${userId}`);
    if (person) {
      return <span className="font-medium">@{person.name}</span>;
    }
    return isOutside(href) ? <OutsideLink href={href}>{children}</OutsideLink> : children;
  },
  code: ({ className, children }) => (
    <code className={className}>
      {typeof children === "string" ? withNames(children, people) : children}
    </code>
  ),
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

const NOBODY: Array<Named> = [];

/**
 * What a page says. HTML in the text shows as text. An image becomes a link, because loading it
 * would tell its host who reads the page. Headings start below the title of the page.
 */
export function Markdown({
  workspaceId,
  text,
  people = NOBODY,
}: {
  workspaceId: string;
  text: string;
  /** Whom `<person:ID>` stands for in a comment. */
  people?: Array<Named>;
}) {
  const components = useMemo(() => componentsFor(workspaceId, people), [workspaceId, people]);
  const isQuick = useMemo(() => isQuickToRender(text), [text]);
  const asWritten = () => <AsWritten text={withNames(text, people)} />;
  if (!isQuick) {
    return asWritten();
  }
  return (
    <Boundary resetKey={text} fallback={asWritten}>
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
