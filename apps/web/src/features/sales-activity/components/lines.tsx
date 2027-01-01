import type { CompanyLine, DealLine, SalesRef } from "@company/shared";
import type { ReactNode } from "react";
import { TextLink } from "@/components/common/text-link";
import { ChangeLine, LineIcon } from "@/features/comments/parts/activity";
import { customerPath } from "@/features/customers/model/address";
import { describeCompanyActivity } from "@/features/customers/model/wording";
import { RelationshipIcon } from "@/features/customers/parts/icons";
import { describeDealActivity } from "@/features/deals/model/wording";
import { AuthorFace, ThreadLink } from "@/features/people/parts/author";
import { projectPath } from "@/features/projects/model/address";
import { Health } from "@/features/projects/parts/health";
import { ofDeal, ofCompany } from "@/features/sales-activity/parts/line-icons";
import { useShell } from "@/hooks/use-shell";
import { formatAgo, formatInstant } from "@/lib/format/time";
import { Written } from "./written.tsx";
import type { Writing } from "./written.tsx";

/** Leads from the activity of one thing to what a line there is about. */
export function Where({ about }: { about: SalesRef }) {
  const { workspace } = useShell();
  return (
    <TextLink
      to={customerPath(workspace.id, about)}
      className="rounded-sm underline-offset-4 hover:text-foreground"
    >
      {about.name}
    </TextLink>
  );
}

export function DealLineItem({
  line,
  writing,
  where,
}: {
  line: DealLine;
  writing: Writing | null;
  where?: ReactNode;
}) {
  const { currency } = useShell().workspace;
  return line.kind === "comment" || line.kind === "logged" ? (
    <Written line={line} writing={writing} where={where} />
  ) : (
    <ChangeLine line={line} icon={<LineIcon icon={ofDeal[line.kind]} />} where={where}>
      {describeDealActivity(line, currency)}
    </ChangeLine>
  );
}

export function CompanyLineItem({ line, writing }: { line: CompanyLine; writing: Writing }) {
  switch (line.kind) {
    case "comment":
    case "logged":
      return <Written line={line} writing={writing} />;
    case "deal":
      return (
        <DealLineItem
          line={line.line}
          writing={null}
          where={<Where about={{ kind: "deal", ...line.deal }} />}
        />
      );
    case "update":
      return <UpdateLine line={line} />;
    default:
      return (
        <ChangeLine
          line={line}
          icon={
            line.kind === "relationship" ? (
              <RelationshipIcon relationship={line.to} />
            ) : (
              <LineIcon icon={ofCompany[line.kind]} />
            )
          }
        >
          {describeCompanyActivity(line)}
        </ChangeLine>
      );
  }
}

/** An update of a project that the company has. */
function UpdateLine({
  line: { by, at, thread, project, health, body },
}: {
  line: Extract<CompanyLine, { kind: "update" }>;
}) {
  const { workspace } = useShell();
  return (
    <article aria-label={`Update by ${by.name}`} className="flex gap-3">
      <span className="flex h-7 w-6 shrink-0 items-center justify-center">
        <AuthorFace by={by} />
      </span>
      <div className="grid min-w-0 flex-1 justify-items-start gap-1">
        <p className="leading-7 wrap-anywhere">
          <span className="font-medium text-foreground">{by.name}</span> wrote an update{" "}
          <time dateTime={at} title={formatInstant(at)}>
            {formatAgo(at)}
          </time>
          {thread ? (
            <>
              {" · "}
              <ThreadLink thread={thread} />
            </>
          ) : null}
          {" · "}
          <TextLink
            to={`${projectPath(workspace.id, { kind: "project", id: project.id })}/updates`}
            className="rounded-sm underline-offset-4 hover:text-foreground"
          >
            {project.name}
          </TextLink>
        </p>
        <Health health={health} />
        <p className="wrap-anywhere whitespace-pre-wrap text-foreground">{body}</p>
      </div>
    </article>
  );
}
