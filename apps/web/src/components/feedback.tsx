import type { UseQueryResult } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, FileQuestion, Inbox, LayoutGrid, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { LinkButton, PendingButton } from "@/components/buttons";
import { Heading, useDocumentTitle } from "@/components/heading";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { codeOf } from "@/lib/api";
import { explain } from "@/lib/messages";

export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <Alert variant="destructive">
      <CircleAlert />
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}

/** Reports a finished action on a screen that has nowhere else to say so. */
export function Notice({ children }: { children: string }) {
  return (
    <Alert role="status">
      <CircleCheck />
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}

export function Loading() {
  useDocumentTitle("Loading");
  return (
    <Empty>
      <Spinner />
    </Empty>
  );
}

/** A whole screen that says one thing. */
export function ScreenMessage({
  title,
  body,
  icon = <CircleAlert />,
  children,
}: {
  title: string;
  body: ReactNode;
  icon?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">{icon}</EmptyMedia>
        <EmptyTitle className="max-w-full">
          <Heading title={title} />
        </EmptyTitle>
        <EmptyDescription>{body}</EmptyDescription>
      </EmptyHeader>
      {children ? <EmptyContent>{children}</EmptyContent> : null}
    </Empty>
  );
}

/** The one answer for anything missing, revoked or out of reach. */
export function Unavailable({ workspace }: { workspace?: { id: string; name: string } }) {
  return (
    <ScreenMessage
      icon={<FileQuestion />}
      title="This item is unavailable"
      body="The link may have expired, or you may not have access."
    >
      {workspace ? (
        <LinkButton icon={Inbox} to={`/w/${workspace.id}/inbox`}>
          Back to inbox
        </LinkButton>
      ) : (
        <LinkButton icon={LayoutGrid} to="/workspaces">
          Your workspaces
        </LinkButton>
      )}
    </ScreenMessage>
  );
}

function Failed({ error, retry, busy }: { error: Error; retry: () => void; busy: boolean }) {
  return (
    <ScreenMessage title="This did not load" body={explain(error)}>
      <PendingButton icon={RotateCcw} pending={busy} onClick={retry}>
        Try again
      </PendingButton>
    </ScreenMessage>
  );
}

/** For a screen whose code failed. */
export function Broken({ retry }: { retry: () => void }) {
  return (
    <ScreenMessage
      title="This screen stopped working"
      body="What you saved is safe. Try again, or open something else."
    >
      <PendingButton icon={RotateCcw} pending={false} onClick={retry}>
        Try again
      </PendingButton>
    </ScreenMessage>
  );
}

/**
 * Shows the data, or why there is none. Losing access wins over data already on screen. A failed
 * reload does not. `frame` surrounds everything but the data.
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
