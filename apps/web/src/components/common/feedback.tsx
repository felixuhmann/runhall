import type { UseQueryResult } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, FileQuestion, Inbox, LayoutGrid, RotateCcw } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { LinkButton, PendingButton } from "@/components/common/buttons";
import { Heading } from "@/components/common/heading";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { FieldError } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { explain } from "@/lib/api/explain";
import { codeOf } from "@/lib/api/refusal";

export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <Alert variant="destructive">
      <CircleAlert />
      <AlertDescription className="wrap-anywhere">{children}</AlertDescription>
    </Alert>
  );
}

/** Says that something a part of the screen needs did not load, and loads it again. */
export const NotLoaded = ({
  query,
  children,
}: {
  /** One query, or several together. */
  query: { isFetching: boolean; refetch: () => void };
  children: ReactNode;
}) => (
  <div className="grid justify-items-start gap-2">
    <ErrorText>{children}</ErrorText>
    <PendingButton
      type="button"
      size="sm"
      variant="outline"
      icon={RotateCcw}
      pending={query.isFetching}
      onClick={() => query.refetch()}
    >
      Try again
    </PendingButton>
  </div>
);

/** Why a single change was refused, in one line below it. Shows nothing without a reason. */
export const SmallError = ({ children }: { children: ReactNode }) => (
  <FieldError className="wrap-anywhere">{children}</FieldError>
);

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
  return (
    <Empty>
      <Spinner />
    </Empty>
  );
}

/** Fills a place with nothing else to show, and says why. For a whole screen the title is a `Heading`. */
export function EmptyState({
  icon: Icon,
  title,
  body,
  children,
}: {
  icon: LucideIcon;
  title: ReactNode;
  body: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Icon aria-hidden />
        </EmptyMedia>
        <EmptyTitle className="max-w-full">{title}</EmptyTitle>
        <EmptyDescription>{body}</EmptyDescription>
      </EmptyHeader>
      {children ? <EmptyContent>{children}</EmptyContent> : null}
    </Empty>
  );
}

/** The one answer for anything missing, revoked or out of reach. */
export function Unavailable({ workspace }: { workspace?: { id: string; name: string } }) {
  return (
    <EmptyState
      icon={FileQuestion}
      title={<Heading title="This item is unavailable" />}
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
    </EmptyState>
  );
}

function Failed({ error, retry, busy }: { error: Error; retry: () => void; busy: boolean }) {
  return (
    <EmptyState
      icon={CircleAlert}
      title={<Heading title="This did not load" />}
      body={explain(error)}
    >
      <PendingButton icon={RotateCcw} pending={busy} onClick={retry}>
        Try again
      </PendingButton>
    </EmptyState>
  );
}

/** For a screen whose code failed. */
export function Broken({ retry }: { retry: () => void }) {
  return (
    <EmptyState
      icon={CircleAlert}
      title={<Heading title="This screen stopped working" />}
      body="What you saved is safe. Try again, or open something else."
    >
      <PendingButton icon={RotateCcw} pending={false} onClick={retry}>
        Try again
      </PendingButton>
    </EmptyState>
  );
}

const asItIs = (state: ReactNode) => state;

/**
 * Shows the data, or why there is none. Losing access wins over data already on screen. A failed
 * reload does not. `frame` surrounds everything but the data.
 */
export function Loaded<Data>({
  query,
  frame = asItIs,
  workspace,
  isKept = false,
  children,
}: {
  query: Pick<UseQueryResult<Data>, "data" | "error" | "isFetching" | "refetch">;
  frame?: (state: ReactNode) => ReactNode;
  /** Where the person still is when only this item is out of reach. */
  workspace?: { id: string; name: string };
  /** The data stays without access too, because someone wrote a text here that is saved nowhere. */
  isKept?: boolean;
  children: (data: Data) => ReactNode;
}) {
  const code = codeOf(query.error);
  if ((code === "not_found" || code === "invalid") && !(isKept && query.data !== undefined)) {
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
