import type { Project } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, SquarePen } from "lucide-react";
import { LinkButton } from "@/components/common/buttons";
import { ErrorText, Loading } from "@/components/common/feedback";
import { pageQuery } from "@/features/pages/api/queries";
import { pagePath } from "@/features/pages/model/address";
import { PageBody } from "@/features/pages/parts/page-body";
import { useShell } from "@/hooks/use-shell";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

/** The text of the home page. Whoever loses access to it sees nothing here. */
export function HomePage({ home: { id, title } }: { home: NonNullable<Project["home"]> }) {
  const { workspace } = useShell();
  const { data: page, error } = useQuery({
    ...pageQuery(workspace.id, id),
    refetchInterval: 5000,
  });
  if (codeOf(error) === "not_found") {
    return null;
  }
  const waiting = error ? <ErrorText>{explain(error)}</ErrorText> : <Loading />;
  return (
    <section aria-label="Home page" className="mt-4 grid gap-3">
      <div className="flex items-center gap-2">
        <BookOpen aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <h2 className="min-w-0 flex-1 font-semibold">Home page</h2>
        <LinkButton
          icon={SquarePen}
          variant="ghost"
          size="sm"
          title={`Open ${title}`}
          to={pagePath(workspace.id, id)}
        >
          Edit
        </LinkButton>
      </div>
      {page ? <PageBody text={page.body} /> : waiting}
    </section>
  );
}
