import type { SharePreview } from "@company/shared";
import type { ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { formatNames } from "@/lib/format/names";

const Fact = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="grid gap-0.5 sm:grid-cols-[7rem_1fr] sm:gap-3">
    <dt className="text-muted-foreground">{title}</dt>
    <dd className="min-w-0 wrap-anywhere">{children}</dd>
  </div>
);

const NAMES_SHOWN = 8;

export function Facts({
  preview: { agent, people, model, messages },
  name,
}: {
  preview: SharePreview;
  name: string | undefined;
}) {
  const names = people.map((person) => person.name);
  const more = names.length - NAMES_SHOWN;
  const removed = messages.reduce((sum, { linksRemoved }) => sum + linksRemoved, 0);
  return (
    <>
      <dl className="grid gap-2">
        <Fact title="Who can read it">
          {`Everyone who can use ${agent.name}: `}
          {formatNames(more > 0 ? [...names.slice(0, NAMES_SHOWN), `${more} more`] : names)}
        </Fact>
        <Fact title="Name">{name ?? "Nothing is included yet"}</Fact>
        <Fact title="Model">
          {model ? `${model.model} answers here` : "Whoever writes first picks one"}
        </Fact>
      </dl>
      <Alert role="note">
        <AlertDescription>
          {removed > 0
            ? `${removed === 1 ? "1 link was" : `${removed} links were`} removed, because ${agent.name} cannot open what ${removed === 1 ? "it leads" : "they lead"} to. `
            : ""}
          Runhall does not find private words that a message quotes. Leave out what should stay with
          you.
        </AlertDescription>
      </Alert>
    </>
  );
}
