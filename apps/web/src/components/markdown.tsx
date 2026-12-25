import { useMemo } from "react";
import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import type { Components } from "react-markdown";
import { Link } from "react-router";
import remarkGfm from "remark-gfm";
import { linkedPageId, pagePath } from "@/lib/pages";

const external = /^(?:https?:\/\/|mailto:)/iu;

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
      return <Link to={pagePath(workspaceId, pageId)}>{children}</Link>;
    }
    return external.test(href) ? <OutsideLink href={href}>{children}</OutsideLink> : children;
  },
  img: ({ src, alt }) =>
    typeof src === "string" && external.test(src) ? (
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
    <div className="overflow-x-auto">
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
  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        // The components above decide what each address may do.
        urlTransform={(address) => address}
        components={components}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
