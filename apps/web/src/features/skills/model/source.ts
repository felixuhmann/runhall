import type { PluginSource, SkillSource, SkillSummary } from "@company/shared";

export const describeSource = ({ source: { kind } }: Pick<SkillSummary, "source">) =>
  ({ written: "Written here", uploaded: "Uploaded", github: "From GitHub" })[kind];

type FromGitHub = Extract<SkillSource, { kind: "github" }>;

export const shortCommit = (commit: string) => commit.slice(0, 7);

/** The folder or one file of it on GitHub, as it was at a commit. */
export const gitHubLink = (
  { owner, repo, path }: Pick<FromGitHub, "owner" | "repo" | "path">,
  commit: string,
  file?: string,
) =>
  [
    `https://github.com/${owner}/${repo}`,
    file === undefined ? "tree" : "blob",
    commit,
    ...[path, file ?? ""].flatMap((part) => (part ? [encodeURI(part).replaceAll("#", "%23")] : [])),
  ].join("/");

/** Where a plugin was added from. `HEAD` is the default branch, which needs no name. */
export const placeOf = ({ owner, repo, ref, path }: Extract<PluginSource, { kind: "github" }>) =>
  [owner, repo, path].filter(Boolean).join("/") + (ref === "HEAD" ? "" : " at " + ref);
