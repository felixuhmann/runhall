import { SEARCH_LIMIT, searchPagesInput } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { parseAsString, useQueryState } from "nuqs";
import { Link } from "react-router";
import { Loaded } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { pagePath } from "@/lib/pages";
import { searchQuery } from "@/lib/queries";
import { useShell } from "@/routes/shell";

export function Search() {
  const { workspace } = useShell();
  const [text] = useQueryState("q", parseAsString.withDefault(""));
  const { data } = searchPagesInput.safeParse({ query: text });
  return (
    <>
      <Heading title="Search" workspace={workspace.name} />
      {data ? (
        <Results query={data.query} />
      ) : (
        <p className="mt-3 text-muted">Type a word, a name or a code such as BIL-42.</p>
      )}
    </>
  );
}

function summary(count: number, query: string) {
  if (count === 0) {
    return `No page mentions “${query}”.`;
  }
  if (count === SEARCH_LIMIT) {
    return `The ${SEARCH_LIMIT} best matches for “${query}”.`;
  }
  return `${count === 1 ? "1 page mentions" : `${count} pages mention`} “${query}”.`;
}

function Results({ query }: { query: string }) {
  const { workspace } = useShell();
  return (
    <Loaded query={useQuery(searchQuery(workspace.id, query))}>
      {(matches) => (
        <>
          <p role="status" className="mt-3 text-muted wrap-anywhere">
            {summary(matches.length, query)}
          </p>
          <ul className="mt-10 border-t border-border">
            {matches.map(({ id, title, snippet }) => (
              <li key={id} className="relative border-b border-border py-5 hover:bg-panel">
                <Link
                  to={pagePath(workspace.id, id)}
                  className="rounded-sm text-heading text-accent wrap-anywhere after:absolute after:inset-0"
                >
                  {title}
                </Link>
                <p className="mt-1 text-nav text-secondary wrap-anywhere">
                  {snippet.map(({ text, hit }, index) =>
                    hit ? (
                      <mark key={index} className="rounded-sm bg-accent-soft font-semibold">
                        {text}
                      </mark>
                    ) : (
                      text
                    ),
                  )}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
    </Loaded>
  );
}
