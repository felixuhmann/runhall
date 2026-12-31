import type { RequestContent, Workspace } from "@company/shared";
import { ChevronDown, FileText, Laptop, TriangleAlert } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { reachOf } from "@/features/chat/model/conversations";
import { Markdown } from "@/features/editor/parts/markdown";
import { pagePath } from "@/features/pages/model/pages";
import { ownComputer } from "@/lib/messages";

/** From here on, a text gets a height of its own, and a button that shows it whole. */
const LONG_TEXT = 1500;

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
      return (
        <div className="grid gap-3">
          <p className="flex items-start gap-2 wrap-anywhere">
            <FileText aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground" />
            <Link
              to={pagePath(workspace.id, content.page.id)}
              className="font-medium underline underline-offset-4"
            >
              {content.page.title}
            </Link>
          </p>
          <p className="text-xs wrap-anywhere text-muted-foreground">
            {reachOf(content.readers, workspace.name)}
          </p>
          <Edits label="Changes" edits={content.edits} />
        </div>
      );
    case "page":
      return <NewPage content={content} workspace={workspace} />;
    case "connected":
      return (
        <div className="grid gap-3">
          <p className="wrap-anywhere">
            {content.account} · <span>{content.label}</span>
          </p>
          <dl aria-label="Arguments" className="grid gap-3 border-t pt-3">
            {content.fields.map(({ name, value, isText }) => (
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
                {content.isMasked
                  ? "Parts are hidden, because they look like a password or key. "
                  : ""}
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
                    content.parts.length > 1 && fields[0]
                      ? `Changes in ${fields[0].value}`
                      : "Changes"
                  }
                  edits={edits}
                />
              ) : null}
            </div>
          ))}
        </div>
      );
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

type Changes = Extract<RequestContent, { kind: "changes" }>;

function Fields({ fields }: Pick<Changes, "fields">) {
  return (
    <dl className="grid gap-3">
      {fields.map(({ name, value }, index) => (
        <div key={index} className="grid gap-1">
          <dt className="text-xs wrap-anywhere text-muted-foreground">{name}</dt>
          <dd>
            <Whole label={name} text={value} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Edits({ label, edits }: Pick<Changes, "edits"> & { label: string }) {
  return (
    <ol aria-label={label} className="grid gap-3">
      {edits.map((edit, index) => (
        <li key={index} className="grid overflow-hidden rounded-lg border">
          {edit.old ? <Passage label="Now" sign="−" text={edit.old} /> : null}
          {edit.new ? (
            <Passage label={edit.old ? "Then" : "Added at the end"} sign="+" text={edit.new} />
          ) : (
            <p className="px-3 py-2 text-muted-foreground">Nothing takes its place.</p>
          )}
        </li>
      ))}
    </ol>
  );
}

function Passage({ label, sign, text }: { label: string; sign: "+" | "−"; text: string }) {
  const Text = sign === "+" ? "ins" : "del";
  return (
    <div
      className={`grid gap-1 border-l-4 px-3 py-2 not-first:border-t ${
        sign === "+"
          ? "border-l-emerald-600 bg-emerald-500/10 dark:border-l-emerald-500"
          : "border-l-destructive bg-destructive/10"
      }`}
    >
      <p className="text-xs text-muted-foreground">
        <span aria-hidden>{sign} </span>
        {label}
      </p>
      <Whole label={label} text={text}>
        <Text className="wrap-anywhere whitespace-pre-wrap no-underline">{text}</Text>
      </Whole>
    </div>
  );
}

/** It opens as people will read it. As text, it also shows what formatting hides, such as addresses. */
function NewPage({
  content: { title, body, parent, readers },
  workspace,
}: {
  content: Extract<RequestContent, { kind: "page" }>;
  workspace: Pick<Workspace, "id" | "name">;
}) {
  const [isText, setIsText] = useState(false);
  return (
    <div className="grid gap-3">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 wrap-anywhere">
        <dt className="text-muted-foreground">New page</dt>
        <dd className="font-medium">{title}</dd>
        <dt className="text-muted-foreground">Place</dt>
        <dd>{parent === null ? "At the top" : `Below ${parent}`}</dd>
        <dt className="text-muted-foreground">Readers</dt>
        <dd>{reachOf(readers, workspace.name)}</dd>
      </dl>
      {body ? (
        <div className="grid gap-2 rounded-lg border px-3 py-2">
          <Button
            variant="ghost"
            size="xs"
            className="justify-self-end"
            aria-pressed={isText}
            onClick={() => {
              setIsText(!isText);
            }}
          >
            Show as text
          </Button>
          <Whole label="Text of the page" text={body}>
            {isText ? undefined : <Markdown workspaceId={workspace.id} text={body} />}
          </Whole>
        </div>
      ) : (
        <p className="text-muted-foreground">The page is empty.</p>
      )}
    </div>
  );
}

export function Whole({
  label,
  text,
  children = <p className="wrap-anywhere whitespace-pre-wrap">{text}</p>,
}: {
  label: string;
  text: string;
  children?: ReactNode;
}) {
  const [isWhole, setIsWhole] = useState(false);
  if (text.length <= LONG_TEXT) {
    return children;
  }
  return (
    <div className="grid gap-2">
      <section
        aria-label={label}
        // Lets people scroll it with the keyboard.
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        className={
          isWhole
            ? "outline-none"
            : "max-h-80 overflow-y-auto rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        }
      >
        {children}
      </section>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {text.length.toLocaleString("en")} characters.
        {isWhole ? null : (
          <>
            Scroll to read all of it.
            <Button
              variant="outline"
              size="xs"
              onClick={() => {
                setIsWhole(true);
              }}
            >
              <ChevronDown aria-hidden data-icon="inline-start" />
              Show it whole
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
