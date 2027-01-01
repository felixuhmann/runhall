import type { RequestContent } from "@company/shared";
import { Whole } from "@/features/requests/parts/whole";

type Changes = Extract<RequestContent, { kind: "changes" }>;

export function Fields({ fields }: Pick<Changes, "fields">) {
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

export function Edits({ label, edits }: Pick<Changes, "edits"> & { label: string }) {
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
        sign === "+" ? "border-l-done bg-inserted/10" : "border-l-destructive bg-destructive/10"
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
