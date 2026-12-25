---
name: plan-feature
description: Turn a user story or issue into a diagram-first implementation plan with affected paths, acceptance checks and a final documentation review. Use when planning a feature, scoping a PR or splitting a larger change before coding.
disable-model-invocation: true
---

# Plan a feature

Write one [diagram-first plan](references/feature-plan.md) on the issue. Stop before implementation. Keep proposed behavior in the plan until the code exists.

## Trace the change

- Read the approved story, decisions and issue discussion. Check the base branch and prerequisite PRs.
- Follow one real action through the code, tests and verification skill. Find reusable components, library features and public interfaces.
- Search existing documentation for the feature, old names, routes, commands and related diagrams. Collect the paths for the final step.
- Resolve ambiguity with a concrete counterexample. Ask the most consequential question first, recommend an answer and mark unresolved scope as proposed.

## Draw first

After the story ID and title, open with the proposed behavior in Mermaid. Label what changes and what stays the same. Use the smallest diagram that answers the reviewer's question.

| Question                              | View                                  |
| ------------------------------------- | ------------------------------------- |
| Which path does the user take?        | Flowchart                             |
| What happens first, fails or retries? | Sequence diagram                      |
| Which transitions are allowed?        | State diagram                         |
| Who owns the data?                    | Entity relationship or module diagram |

When alternatives matter, sketch them against the same example and state the trade-off in one sentence. Use short labels, tables and checklists. Skip prose that repeats the diagram.

## Order the work

1. **Scope.** State the outcome, exclusions, base and dependencies. Split PRs only where each can be verified independently.
2. **Changes.** Order demonstrable slices by dependency. Name affected paths, public interfaces, existing behavior to reuse and any proposed files. Flag migration, concurrency or recovery risks where relevant.
3. **Verification.** Map each criterion to a starting state, action, independent expected result and proof. Include an unchanged case, actual project commands, the verification skill and reviewer evidence. Mark unverified assumptions. Replace the example paths and commands with those found in the project.

Update the existing issue plan when authorized. Preserve completed items and human edits. Otherwise return the proposed plan. Keep it ready for `/poteto-mode` in a fresh worktree without creating per-step files.

## End every implementation with a documentation check

Make this the final checklist in every planned PR. The implementer completes it after verifying the change, before marking the PR ready.

- [ ] Compare the final diff and observed behavior with **all existing documentation**. Recheck the paths named in the plan and search for other references to changed behavior.
- [ ] Update every affected document in the same PR. Lead with diagrams. Keep user flows beside stories and technical diagrams in `docs/architecture/`. Refresh usage examples, setup instructions, API contracts and the feature map wherever affected. Include `/maintain-verification-skill` when the verification workflow changes and PStack is available.
- [ ] Preserve meeting history and approved intent. If the code contradicts an approved requirement, resolve the mismatch before closing. Never rewrite the requirement to justify a regression.
- [ ] Render changed diagrams, check links and examples, run available documentation checks and rerun affected verification. Record the evidence or explain why no edits were needed. Unresolved drift or missing verification blocks completion.
