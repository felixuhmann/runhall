import type { Recording } from "@company/shared";

export function RecordedActions({ actions }: { actions: Recording["actions"] }) {
  return (
    <section
      aria-labelledby="actions"
      className="grid content-start gap-3 text-sm lg:col-span-2 lg:overflow-y-auto lg:pt-4 lg:pb-16"
    >
      <h2 id="actions" className="font-medium">
        What you did
      </h2>
      <ol className="grid gap-2 wrap-anywhere">
        {actions.map(({ url, text }, index) => (
          // Two actions can be the same, and their order never changes.
          <li key={index} className="grid gap-1">
            {url !== actions[index - 1]?.url && !text.startsWith("Open ") ? (
              <span className="text-muted-foreground">{url}</span>
            ) : null}
            <span>{text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
