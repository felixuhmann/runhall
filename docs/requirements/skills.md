# Reusable and improving skills

```mermaid
flowchart LR
  A[Install or write skill] --> B[Runs keep their version]
  B --> C[Observe outcome and edits]
  C --> D[Replay on examples]
  D --> E[Publish or roll back]
```

## SKILL-1 Install a skill

Draft · Next · [Source](../meetings/2026-12-26/decisions.md#skill)

As a teammate, I want to reuse an existing playbook so teams can bring their own methods.

1. In Connections → Skills, I add a skill from a public GitHub link, by upload or by hand. Before it is installed I see its instructions, every file, which files are scripts and what else it says it needs.
2. A skill is for the team or only mine. Nobody else finds mine, and a public agent never uses it.
3. I switch a skill on for some agents or for all. An agent loads it when a task matches, and finds other team skills by searching. I start any skill I can see with `/`, with my words after it.
4. A run keeps the version it began with. The next one takes the newest.
5. A skill from GitHub stays at its commit. When there is a newer one, I see what changes before I apply it. To change it myself, I make a copy.
6. An archived skill is no longer used. It can be brought back, and earlier threads still name it.
7. Before a run, show which connections a skill lacks. This follows with [connections](../architecture/agents.md#implementation).

## SKILL-2 Improve from outcomes

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#skill)

As a workflow owner, I want skills to learn from edits and actual results so the same correction sticks.

1. Repeated edits yield a candidate revision with example IDs and a readable diff.
2. Evaluate on held-out examples with simulated tools and record before and after results.
3. Publish a passing candidate automatically under the selected policy and retain the prior version on a regression.

## SKILL-3 Roll back learning

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#skill)

As a team lead, I want to undo a bad revision so future jobs recover.

1. Every edit adds a version with its author, the time and what changed, if someone says it. Restoring an old one adds it again as the newest, and the next run uses it.
2. Each run and thread still names the version it used, also after an edit or an archive.
3. A private example cannot become a shared training fixture through promotion.
