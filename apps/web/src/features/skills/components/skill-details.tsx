import type { SkillVersion } from "@company/shared";
import { Part } from "@/features/skills/parts/part";

export function Skipped({ files }: { files: Array<{ path: string; reason: string }> }) {
  return files.length > 0 ? (
    <Part title="Left out">
      <ul className="grid gap-1 text-sm text-muted-foreground">
        {files.map(({ path, reason }) => (
          <li key={path} className="wrap-anywhere">
            <span className="text-foreground">{path}</span>: {reason}
          </li>
        ))}
      </ul>
    </Part>
  ) : null;
}

/** What a `SKILL.md` says besides its name, description and instructions. */
export function Details({ details }: { details: SkillVersion["details"] }) {
  return details.length > 0 ? (
    <Part title="More from its SKILL.md">
      <dl className="grid gap-1 text-sm">
        {details.map(({ name, value }) => (
          <div key={name} className="flex flex-wrap gap-x-2 wrap-anywhere">
            <dt className="text-muted-foreground">{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Part>
  ) : null;
}

/** The text exactly as an agent gets it, not as the formatted page it could be. */
export const Instructions = ({ text }: { text: string }) => (
  <pre
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the keyboard can scroll it too
    tabIndex={0}
    className="max-h-96 overflow-auto rounded-lg border bg-muted/40 p-3 font-sans text-sm wrap-anywhere whitespace-pre-wrap outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
  >
    {text}
  </pre>
);
