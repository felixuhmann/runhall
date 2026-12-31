import { isQuickToRender, limitDepth, withNames } from "@company/shared";
import { useMemo } from "react";
import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import type { Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Boundary } from "@/components/common/boundary";
import { Alert, AlertDescription } from "@/components/ui/alert";
import type { Named } from "@/features/comments/model/comments";
import { targetOf } from "@/features/editor/model/live-links";
import { LiveLink } from "@/features/editor/parts/live-link";
import { isOutside } from "@/features/pages/model/address";
import { remarkCallouts } from "@/lib/callouts";

function OutsideLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

const nameIn = (people: Array<Named>) => (id: string) => people.find((it) => it.id === id)?.name;

const componentsFor = (workspaceId: string, people: Array<Named>): Components => ({
  a: ({ href = "", children }) => {
    const target = targetOf(href);
    if (target) {
      return (
        <LiveLink workspaceId={workspaceId} target={target}>
          {children === href ? undefined : children}
        </LiveLink>
      );
    }
    const person = people.find(({ kind, id }) => href === `${kind}:${id}`);
    if (person) {
      return <span className="font-medium">@{person.name}</span>;
    }
    return isOutside(href) ? <OutsideLink href={href}>{children}</OutsideLink> : children;
  },
  code: ({ className, children }) => (
    <code className={className}>
      {typeof children === "string" ? withNames(children, nameIn(people)) : children}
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
 * would tell its host who reads the page. Headings start below the title of the page. It is always
 * one element, so that it takes one place in a grid.
 */
export function Markdown({
  workspaceId,
  text,
  people = NOBODY,
  isPage = false,
}: {
  workspaceId: string;
  text: string;
  /** Whom `<person:ID>` and `<agent:ID>` stand for in a comment. */
  people?: Array<Named>;
  /** Looks like the text of a page, with more room and larger headings. */
  isPage?: boolean;
}) {
  const components = useMemo(() => componentsFor(workspaceId, people), [workspaceId, people]);
  const isQuick = useMemo(() => isQuickToRender(text), [text]);
  const asWritten = () => <AsWritten text={withNames(text, nameIn(people))} />;
  if (!isQuick) {
    return asWritten();
  }
  return (
    <Boundary resetKey={text} fallback={asWritten}>
      <div className={`typeset min-w-0 wrap-anywhere ${isPage ? "typeset-page" : ""}`}>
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
    <div>
      <Alert role="note">
        <AlertDescription>
          The formatting of this text is too complex to show, so it appears as it was written.
        </AlertDescription>
      </Alert>
      <p className="wrap-anywhere whitespace-pre-wrap">{text}</p>
    </div>
  );
}
