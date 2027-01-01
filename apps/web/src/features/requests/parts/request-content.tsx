import type { RequestContent, Workspace } from "@company/shared";
import { FileText, Laptop, TriangleAlert } from "lucide-react";
import { Link } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { reachOf } from "@/features/chat/model/work-text";
import { ownComputer } from "@/features/devices/model/wording";
import { pagePath } from "@/features/pages/model/address";
import { Edits, Fields } from "@/features/requests/parts/changes";
import { NewPage } from "@/features/requests/parts/new-page";
import { Whole } from "@/features/requests/parts/whole";

type Of<Kind extends RequestContent["kind"]> = Extract<RequestContent, { kind: Kind }>;

/** Everything the call does. Nothing is left out without a word. */
export function CallContent({
  content,
  workspace,
}: {
  content: Exclude<RequestContent, { kind: "questions" }>;
  workspace: Pick<Workspace, "id" | "name">;
}) {
  switch (content.kind) {
    case "takeover":
      return null;
    case "edits":
      return <PageEdits content={content} workspace={workspace} />;
    case "page":
      return <NewPage content={content} workspace={workspace} />;
    case "connected":
      return <ConnectedCall content={content} />;
    case "fields":
      return <Fields fields={content.fields} />;
    case "changes":
      return (
        <div className="grid gap-3">
          <Fields fields={content.fields} />
          {content.edits.length > 0 ? (
            <div className="grid gap-1">
              <p className="text-xs wrap-anywhere text-muted-foreground">{content.text}</p>
              <Edits label={content.text} edits={content.edits} />
            </div>
          ) : null}
        </div>
      );
    case "mac":
      return <ComputerCall content={content} />;
    case "command":
      return (
        <div className="rounded-lg border bg-muted/40 px-3 py-2">
          <Whole label="Command" text={content.command}>
            <pre className="font-mono text-xs wrap-anywhere whitespace-pre-wrap">
              {content.command}
            </pre>
          </Whole>
        </div>
      );
  }
}

function PageEdits({
  content: { page, readers, edits },
  workspace,
}: {
  content: Of<"edits">;
  workspace: Pick<Workspace, "id" | "name">;
}) {
  return (
    <div className="grid gap-3">
      <p className="flex items-start gap-2 wrap-anywhere">
        <FileText aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground" />
        <Link
          to={pagePath(workspace.id, page.id)}
          className="font-medium underline underline-offset-4"
        >
          {page.title}
        </Link>
      </p>
      <p className="text-xs wrap-anywhere text-muted-foreground">
        {reachOf(readers, workspace.name)}
      </p>
      <Edits label="Changes" edits={edits} />
    </div>
  );
}

function ConnectedCall({ content: { account, label, fields } }: { content: Of<"connected"> }) {
  return (
    <div className="grid gap-3">
      <p className="wrap-anywhere">
        {account} · <span>{label}</span>
      </p>
      <dl aria-label="Arguments" className="grid gap-3 border-t pt-3">
        {fields.map(({ name, value, isText }) => (
          <div key={name} className="grid gap-1">
            <dt className="text-xs wrap-anywhere text-muted-foreground">
              {name} · {isText ? "Text" : "JSON"}
            </dt>
            <dd>
              <Whole label={name} text={value} />
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** A call on someone’s own computer, which Runhall cannot look into. */
function ComputerCall({ content }: { content: Of<"mac"> }) {
  return (
    <div className="grid gap-3">
      <p className="flex items-start gap-2 text-muted-foreground">
        <Laptop aria-hidden className="mt-1 size-4 shrink-0" />
        <span className="min-w-0 wrap-anywhere">
          This runs on {ownComputer[content.platform]}
          {content.hasPath ? "." : `, in ${content.folder}.`}
        </span>
      </p>
      {content.isMasked || content.isCut ? (
        <Alert>
          <TriangleAlert aria-hidden />
          <AlertDescription>
            {content.isMasked ? "Parts are hidden, because they look like a password or key. " : ""}
            {content.isCut ? "Only the first 8 KB are shown. " : ""}
            Allow this only if you know the rest.
          </AlertDescription>
        </Alert>
      ) : null}
      {content.parts.map(({ fields, edits }, index) => (
        <div key={index} className={`grid gap-3 ${index > 0 ? "border-t pt-3" : ""}`}>
          <Fields fields={fields} />
          {edits.length > 0 ? (
            <Edits
              label={
                content.parts.length > 1 && fields[0] ? `Changes in ${fields[0].value}` : "Changes"
              }
              edits={edits}
            />
          ) : null}
        </div>
      ))}
    </div>
  );
}
