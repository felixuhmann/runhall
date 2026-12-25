# Reusable and improving skills

```mermaid
flowchart LR
  A[Install or write skill] --> B[Run pinned version]
  B --> C[Observe outcome and edits]
  C --> D[Replay on examples]
  D --> E[Publish or roll back]
```

## SKILL-1 Install a skill

Draft · Next · [Source](../meetings/2026-12-25/decisions.md#skill)

As a builder, I want to reuse an existing playbook so teams can bring their own methods.

1. Import a versioned skill with instructions, inputs, outputs and tool requirements.
2. Show unmet dependencies before scheduling a run.
3. Existing jobs retain their recorded version across upgrades.
4. In Connections → Skills, edit instructions, choose which agents can use the skill, review its tool requirements and preview the next version before publishing.

## SKILL-2 Improve from outcomes

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#skill)

As a workflow owner, I want skills to learn from edits and actual results so the same correction sticks.

1. Repeated edits yield a candidate revision with example IDs and a readable diff.
2. Evaluate on held-out examples with simulated tools and record before and after results.
3. Publish a passing candidate automatically under the selected policy and retain the prior version on a regression.

## SKILL-3 Roll back learning

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#skill)

As a team lead, I want to undo a bad revision so future jobs recover.

1. Switching to a previous version changes the next run and records the reason.
2. Historical receipts still identify the version actually used.
3. A private example cannot become a shared training fixture through promotion.
