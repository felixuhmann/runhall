import type { UseQueryResult } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Button, buttonVariants } from "@/components/ui/button";
import { Heading, useDocumentTitle } from "@/components/heading";
import { codeOf } from "@/lib/api";
import { explain } from "@/lib/messages";

export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="mt-4 rounded-lg bg-danger-soft px-4 py-3 text-nav text-danger">
      {children}
    </p>
  );
}

/** Reports a finished action and takes focus, since the control that started it may be gone. */
export function Notice({ children }: { children: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, [children]);
  return (
    <p
      ref={ref}
      role="status"
      tabIndex={-1}
      className="mt-6 rounded-lg bg-team-soft px-4 py-3 text-nav text-team outline-none wrap-anywhere"
    >
      {children}
    </p>
  );
}

function Loading() {
  useDocumentTitle("Loading");
  return (
    <p role="status" className="text-muted">
      Loading
    </p>
  );
}

/** The one answer for anything missing, revoked or out of reach. */
export function Unavailable({ workspace }: { workspace?: { id: string; name: string } }) {
  return (
    <div>
      <Heading title="This item is unavailable" />
      {workspace ? (
        <p className="mt-3 text-muted">Your current workspace is {workspace.name}.</p>
      ) : null}
      <p className="mt-10 border-t border-border pt-10">
        The link may have expired, or you may not have access.
      </p>
      <div className="mt-10 flex flex-wrap gap-4">
        {workspace ? (
          <Link to={`/w/${workspace.id}/inbox`} className={buttonVariants()}>
            Back to inbox
          </Link>
        ) : null}
        <Link
          to={workspace ? `/workspaces?from=${workspace.id}` : "/workspaces"}
          className={buttonVariants({ variant: workspace ? "outline" : "primary" })}
        >
          Your workspaces
        </Link>
      </div>
    </div>
  );
}

function Failed({ error, retry, busy }: { error: Error; retry: () => void; busy: boolean }) {
  return (
    <div>
      <Heading title="This did not load" />
      <p className="mt-3 mb-8 text-muted">{explain(error)}</p>
      <Button pending={busy} onClick={retry}>
        Try again
      </Button>
    </div>
  );
}

/** For a screen whose code failed. */
export function Broken({ retry }: { retry: () => void }) {
  return (
    <div>
      <Heading title="This screen stopped working" />
      <p className="mt-3 mb-8 text-muted">
        What you saved is safe. Try again, or open something else.
      </p>
      <Button onClick={retry}>Try again</Button>
    </div>
  );
}

/**
 * Shows the data, or why there is none. Losing access wins over data already on screen. A failed
 * reload does not. `frame` surrounds everything but the data, where no layout exists yet.
 */
export function Loaded<Data>({
  query,
  frame = (state) => state,
  workspace,
  children,
}: {
  query: Pick<UseQueryResult<Data>, "data" | "error" | "isFetching" | "refetch">;
  frame?: (state: ReactNode) => ReactNode;
  /** Where the person still is when only this item is out of reach. */
  workspace?: { id: string; name: string };
  children: (data: Data) => ReactNode;
}) {
  const code = codeOf(query.error);
  if (code === "not_found" || code === "invalid") {
    return frame(workspace ? <Unavailable workspace={workspace} /> : <Unavailable />);
  }
  if (query.data !== undefined) {
    return children(query.data);
  }
  if (query.error) {
    return frame(
      <Failed error={query.error} retry={() => void query.refetch()} busy={query.isFetching} />,
    );
  }
  return frame(<Loading />);
}
