# WORK-1, WORK-3, WORK-4, WORK-6 to WORK-11, MEM-14 · Issues, projects and objectives

**Approved by the founder on 27 December 2026, together with the [decisions](../meetings/2026-12-27/work.md). All nine steps are built, as [issues](README.md#issues), [projects and objectives](README.md#projects) and [saved views](README.md#saved-views).** Linear is the reference. The [prototype screens](../../design/Work.figcraft) show how it looks, on the page Work · Screens.

```mermaid
flowchart TD
    O[Objective: a goal of the company]:::new
    P[Project: work with an outcome and an end]:::new
    M[Milestone]:::new
    I[Issue FOR-12: one piece of work]:::new
    S[Sub-issue]:::new
    H[Page in the brain]
    T[Thread of an agent]
    N[Inbox]
    O ---|several to several| P
    P --> M
    P -->|one project or none| I
    M --> I
    I --> S
    P -->|its home| H
    O -->|its home| H
    I -->|delegate, or mention an agent| T
    T -->|comments, status| I
    I -->|assigned, mentioned, commented, closed| N
    classDef new stroke-width:3px,stroke-dasharray:6 4
```

Dashed boxes are new. Pages, threads and the inbox stay as they are and gain a link to work.

**Change.** A team tracks its work in Runhall. People and agents create, find, discuss and change the same issues. A person stays responsible while an agent does the work. How threads, approvals, page access and search ranking work is unchanged.

## What comes from Linear and what differs

| Topic         | Linear                                          | Runhall                                                                                                                      |
| ------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Teams         | Issues belong to a team, `ENG-12`               | No teams. The workspace has one prefix, `FOR-12`. Admins can change it, and links hold because addresses use only the number |
| Statuses      | Backlog, Todo, In Progress, Done, Canceled, own | Fixed: Backlog, To do, In progress, In review, Done, Canceled, Duplicate                                                     |
| Waiting       | A “blocked by” relation                         | The same, with a marker on the row and the card                                                                              |
| Project       | One for each issue                              | The same                                                                                                                     |
| Objectives    | Initiatives, which group projects               | The same, called objectives. A project can serve several                                                                     |
| Description   | Belongs to the project, below a short summary   | A summary of one line, and the home page in the brain as the description, so it has history, search and links                |
| Health        | Comes with each update                          | The same: On track, At risk or Off track. Without an update it says so                                                       |
| Agents        | A person is assignee, an agent is delegate      | The same, and the agent’s work is a normal Runhall thread                                                                    |
| Who sees work | Private teams                                   | Everyone in the workspace, with every agent. Confidential details go on a restricted page                                    |
| Who changes   | Every member                                    | Every member and agent. Only the author edits or deletes a comment                                                           |

## An agent works on an issue

```mermaid
sequenceDiagram
    actor Jay
    participant I as Issue FOR-12
    participant T as Thread of Cleo
    participant C as Cleo
    Jay->>I: Agent: Cleo. Jay stays assignee
    Note over I,T: One transaction
    I->>I: Backlog or To do becomes In progress
    I->>T: New thread owned by Jay, “Work on FOR-12”
    T->>C: Run starts
    C->>I: read_issue, always as it is now
    alt Needs an answer or an approval
        C->>T: Card, which reaches Jay’s inbox as today
    else Has a result
        C->>I: comment_on_issue, then In review
        I-->>Jay: News in the inbox
    end
    Jay->>I: “@Cleo the total is wrong”
    I->>T: Next message in the same thread
```

- **One thread for each issue and agent.** With a public agent it is shared. With a private agent it is **Only me**, one for each person. Later mentions continue it.
- **The issue lists its threads** with agent, state and time. Whoever cannot open a thread does not see it there, only the agent in the property and what it wrote on the issue.
- **The agent reports with a tool, because its instructions say so.** Nothing copies its answers, so a private exchange in the thread never lands on the issue. Ten jobs on a real model test this before the PR is ready.
- **It closes nothing by itself.** The instructions say to use In review when a person should look, and Done only when asked.
- **A mention by an agent starts no work.** It hands work over with the tools it has. This avoids two agents that keep calling each other.
- Removing the agent from an issue does not stop its run. **Stop** stays in the thread.

## The data

```mermaid
erDiagram
    ISSUE_COUNTER ||--o{ ISSUE : "numbers, one row a workspace"
    ISSUE ||--|{ ISSUE_REVISION : "title and text, like a page"
    ISSUE ||--o{ WORK_EVENT : "who changed what, append-only"
    ISSUE ||--o{ ISSUE_COMMENT : "with one level of replies"
    ISSUE ||--o{ ISSUE_FOLLOWER : "seen up to when"
    ISSUE }o--o{ LABEL : has
    ISSUE |o--o{ ISSUE : "parent, blocks, related, duplicate of"
    ISSUE ||--o{ CONVERSATION : "work of agents"
    AGENT |o--o{ ISSUE : "works on"
    PROJECT |o--o{ ISSUE : groups
    PROJECT ||--o{ MILESTONE : has
    MILESTONE |o--o{ ISSUE : "same project only"
    PROJECT ||--|| PAGE : home
    PROJECT ||--o{ PROJECT_LINK : "pages and web addresses"
    OBJECTIVE }o--o{ PROJECT : "is served by"
    OBJECTIVE ||--|| PAGE : home
    PROJECT ||--o{ WORK_UPDATE : "health and words"
    OBJECTIVE ||--o{ WORK_UPDATE : "health and words"
    WORKSPACE ||--o{ SAVED_VIEW : "a name and what a list shows"
```

**A project and an objective each have a summary**, one optional line under the name. Lists, search and agents show it, so that a project makes sense before anyone opens its home page.

**Issues get tables of their own instead of being pages with properties.** Pages would bring the editor and history for free, but every page list, the sidebar and page access would need an exception. Issues reuse the editor, the ten-minute rule for versions and the 30 days in Trash.

| Rule               | How                                                                                                                                                                                                         |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two people at once | A change names the value the person saw. If it is another one by now, nothing is saved and the screen shows it. Different properties never collide. Text works like a page, with the revision it began from |
| A repeated request | The browser chooses the ID of an issue and a comment. A property that already has the new value counts as saved. So nothing appears twice                                                                   |
| Big lists          | The browser loads the short form of all issues once, then every 5 seconds only what changed. The cursor is a transaction ID, so a slow save is not missed                                                   |
| Filters            | One function in `packages/shared` decides what matches, for the screen and for agents. Board, list and counts use the same result                                                                           |
| Progress           | Counted from issues: done of all that are not canceled or duplicates. A milestone is complete when it has issues and all are closed. Nothing closes a project or an objective by itself                     |
| Someone leaves     | Their open issues, projects and objectives lose them in the transaction that removes them, with a line in the activity. The question before removal names how many                                          |
| Trash              | An issue in Trash leaves lists, counts, search and agents at once. Issues of a project in Trash show no project until it is restored. The home page stays                                                   |

## Screens

| Place                | What is there                                                                                                                                                                             |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Issues** in rail   | My issues, Active, Backlog, All and saved views in the panel. List or board, grouped by status, assignee, agent, project, priority or label. The address holds view, filters and grouping |
| An issue             | Title, text, sub-issues, then activity and comments. Properties and threads on the right. Previous and next follow the list one came from                                                 |
| **Projects** in rail | All, My projects, At risk and Objectives in the panel. A table with lead, health, progress and target date                                                                                |
| A project            | Overview with summary, home page, latest update, milestones and links. Then Issues and Updates                                                                                            |
| An objective         | Overview with summary, home page, owner, target date, latest update and its projects with their health                                                                                    |

Keys as in Linear, outside text fields: `C` new issue, `S` status, `P` priority, `A` assignee, `I` assign to me, `L` label, `F` filter, `J` and `K` to move, `X` to select several. `V` switches list and board, because Command and B already closes the sidebar. Every key has a button, and dragging a card has a menu.

`<issue:12>` in a page, comment or answer shows number, title and status as they are now, like `<page:ID>`. A pasted address of an issue or a page becomes one.

## Scope

**Outcome.** A team of ten can stop using its issue tracker for work it does in Runhall, and an agent can take an issue from To do to In review.

**Not included: a calendar.** Linear has none, and before meetings and schedules exist it would hold only due dates. Overdue and due this week are filters instead. [WORK-2](../requirements/work.md#work-2-plan-time) stays a draft until then.

**Not included, proposed for later.** From Linear: cycles, estimates, triage, templates, a timeline, label groups, reactions, resolving comments, comments on updates, comments on a passage and email notifications. With schedules: recurring issues and reminders to write an update. With other features: linked GitHub issues, customers, deals and meetings. On its own: import from Linear, and images and files on issues. The last two are the likeliest to be missed first.

**Base.** The branch that [removes Ask](clearer-workspace.md#without-ask) in [#42](https://github.com/felixuhmann/runhall/pull/42), so that every thread has an agent. The rest of the clearer workspace joins when it reaches `main`.

## Implementation

```mermaid
flowchart LR
    P1[1 Issues] --> P2[2 Board, filters, labels]
    P1 --> P3[3 Comments and news]
    P1 --> P4[4 Search and agent tools]
    P3 & P4 --> P5[5 Delegate to an agent]
    P1 --> P6[6 Sub-issues and relations]
    P2 & P4 --> P7[7 Projects]
    P7 --> P8[8 Updates and objectives]
    P2 --> P9[9 Saved views]
```

After 1, pull requests 2, 3, 4 and 6 can run at the same time in separate worktrees.

| PR  | Change                                                                                                                                                                                                                                                       | Affected paths                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 ✓ | Tables for counter, issue, revision and event, each with a policy. Create, open, change title, text, status, priority, assignee and due date. Activity, Trash, a list by status and the prefix in Settings. Removing a member clears what they were assigned | New: a migration, `issue-contracts.ts` in shared, `domain/issue.ts`, `services/issues.ts`, `issue-records.ts`, `lib/issues.ts`, `components/issues/`, `issues-panel.tsx`, `routes/issues.tsx`, `routes/issue.tsx`, and in the editor `draft.tsx`, `text-editor.tsx`, `title-box.tsx`, `plain-text.tsx`, `issue-editor.tsx`, `issue-text.tsx` and `issue-layout.tsx`. Changed: `schema.prisma`, `contracts.ts`, `endpoints.ts`, `controllers/routes.ts`, `domain/events.ts`, `domain/page.ts`, `repositories/database.ts` with the hourly purge, `workspace-records.ts`, `people.ts`, `pages.ts`, `workspaces.ts`, the editor of pages, `autosave.ts`, `queries.ts`, `messages.ts`, `app.tsx`, `app-sidebar.tsx`, `search-menu.tsx`, `screen.tsx`, `confirm.tsx`, `buttons.tsx`, `routes/members.tsx`, `routes/settings.tsx` |
| 2 ✓ | Labels, board, filters, grouping, order by priority, by hand, by date, My issues, keys and changing several at once. Drag as the page tree does, without a new library                                                                                       | New: a migration, `issue-filter.ts` in shared, `label-records.ts`, `services/labels.ts`, `lib/keys.ts`, `use-issue-list.ts`, `use-edits.tsx` and `use-focused-issue.ts` in `hooks/`, and in `components/issues/` the toolbar, list, board, item, labels, dialog, selection, drag and drawing. Changed: `schema.prisma`, `issue-contracts.ts`, `endpoints.ts`, `controllers/routes.ts`, `domain/issue.ts`, `services/issues.ts`, `issue-records.ts`, `lib/issues.ts`, `queries.ts`, `issues-panel.tsx`, `routes/issues.tsx`, `routes/issue.tsx`, `playwright.config.ts`                                                                                                                                                                                                                                                      |
| 3 ✓ | Comments with replies, `@` for people, following, and news about issues in the inbox. News of threads keep their query, and a second one adds issues                                                                                                         | New: a migration, `mentions.ts` and `inbox-contracts.ts` in shared, `services/comments.ts`, `comment-records.ts`, `lib/comments.ts`, `comments.tsx`, `comment-box.tsx` and `typed-menu.tsx`, which `/` for skills uses too. Changed: `schema.prisma`, `issue-contracts.ts`, `contracts.ts`, `endpoints.ts`, `controllers/routes.ts`, `domain/issue.ts`, `services/issues.ts`, `services/inbox.ts`, `issue-records.ts`, `actor-records.ts`, `activity.tsx`, `issue-editor.tsx`, `leave-guard.tsx`, `markdown.tsx`, `author.tsx`, `skill-menu.tsx`, `row-menu.tsx`, `inbox-panel.tsx`, `routes/inbox.tsx`, `routes/issue.tsx`, `queries.ts`, `lib/inbox.ts`, `lib/issues.ts` and `leaving.ts`                                                                                                                                 |
| 4 ✓ | Passages for issues and comments, so search finds them by words and meaning. `FOR-12` finds that issue first. Tools `find_issues` with the filter of the lists, `read_issue`, `create_issue`, `change_issue` and `comment_on_issue`. The link `<issue:12>`   | New: two migrations, `search-contracts.ts` in shared, `services/tools/issues.ts`, `domain/issue-tools.ts`, `domain/names.ts` and `issue-name.tsx`. Changed: `schema.prisma`, `issue-contracts.ts`, `mentions.ts`, `issue-filter.ts`, `contracts.ts`, `domain/issue.ts`, `domain/lookup.ts`, `domain/search.ts`, `services/issues.ts`, `services/comments.ts`, `services/inbox.ts`, `services/search.ts`, `registry.ts`, `passages.ts`, `issue-records.ts`, `comment-records.ts`, `actor-records.ts`, `live-links.tsx`, `paste.ts`, `markdown.tsx`, `search-menu.tsx`, `activity.tsx`, `comments.tsx`, `comment-box.tsx`, `work-done.tsx`, `routes/inbox.tsx`, `lib/comments.ts`, `lib/issues.ts`, `lib/pages.ts`                                                                                                            |
| 5 ✓ | The property **Agent**, mentions of agents and the threads of an issue. The start and the next message go through what `ask` and `say` use today, split so that they can join a transaction                                                                  | New: a migration, `services/issue-work.ts`, `agent-picker.tsx` and `issue-threads.tsx`. Changed: `schema.prisma`, the contracts, `issue-filter.ts` and `mentions.ts` in shared, `domain/issue.ts`, `issue-tools.ts`, `names.ts`, `services/issues.ts`, `comments.ts`, `conversations.ts`, `agents.ts`, `threads.ts`, `model-request.ts`, `tools/issues.ts`, `tools/flag.ts`, the records of issues, comments, runs and threads, `routes/issue.tsx`, `routes/issues.tsx`, `use-issue-list.ts`, `chat.tsx`, `thread-bar.tsx`, `markdown.tsx` and `components/issues/`                                                                                                                                                                                                                                                         |
| 6 ✓ | Parent, blocks, related and duplicate of. A new sub-issue takes the priority from its parent, and the project from step 7 on. A loop is refused. `read_issue`, `create_issue` and `change_issue` know both                                                   | New: a migration, `use-issue-edit.ts`, `lib/relations.ts`, `issue-label.tsx`, `issue-picker.tsx`, `marks.tsx`, `relations.tsx` and `sub-issues.tsx`. Changed: `schema.prisma`, `issue-contracts.ts`, `contracts.ts`, `failures.ts`, `domain/issue.ts`, `issue-records.ts`, `services/issues.ts`, `activity.tsx`, `new-issue-dialog.tsx`, `pickers.tsx`, `properties.tsx`, `routes/issue.tsx`, `routes/issues.tsx`, `lib/issues.ts`, `messages.ts` and `queries.ts`                                                                                                                                                                                                                                                                                                                                                          |
| 7 ✓ | Projects with summary, lead, status, dates, milestones, links and a home page made in the same transaction. Project and milestone of issues, the project as filter and group. Projects in the search. Tools to find, read, create and change projects        | New: a migration, `project-contracts.ts`, `domain/project.ts`, `domain/project-tools.ts`, `project-records.ts`, `services/projects.ts`, `services/tools/projects.ts`, `lib/projects.ts`, `components/projects`, `projects-panel.tsx`, `routes/projects.tsx` and `routes/project.tsx`. Changed: `schema.prisma`, `issue-contracts.ts`, `issue-filter.ts`, `search-contracts.ts`, `domain/issue.ts`, `domain/lookup.ts`, `issue-records.ts`, `passages.ts`, `services/issues.ts`, `services/people.ts`, `services/search.ts`, `services/tools/issues.ts`, `properties.tsx`, `pickers.tsx`, `new-issue-dialog.tsx`, `page-relations.tsx`, `search-menu.tsx`, `work-done.tsx` and `routes/issues.tsx`                                                                                                                           |
| 8 ✓ | Updates with health for projects. Objectives with summary, owner, dates, status, home page, projects and updates, in the tables, services and screens of projects. The tool `post_update`, and `kind` in the four tools for projects                         | New: a migration, `updates.tsx`, `served-by.tsx` and `project-table.tsx`. Changed: `schema.prisma`, `project-contracts.ts`, `domain/project.ts`, `domain/project-tools.ts`, `project-records.ts`, `services/projects.ts`, `services/tools/projects.ts`, `search-menu.tsx`, `projects-panel.tsx`, `routes/project.tsx`, `routes/projects.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| 9 ✓ | Save filters, grouping and layout as a view for everyone                                                                                                                                                                                                     | New: a migration, `services/views.ts`, `view-records.ts` and `view-actions.tsx`. Changed: `schema.prisma`, `issue-filter.ts`, which holds the contracts of the list now, `issue-contracts.ts`, `endpoints.ts`, `controllers/routes.ts`, `domain/issue.ts`, `services/issues.ts`, `lib/issues.ts`, `lib/queries.ts`, `use-issue-list.ts`, `toolbar.tsx`, `text-dialog.tsx`, `issues-panel.tsx`, `routes/issues.tsx` and `routes/issue.tsx`                                                                                                                                                                                                                                                                                                                                                                                   |

### Risks

- **Deadlock (PR 5).** An agent that comments holds its thread and then needs the issue. So the thread is always locked first and the issue last. Delegating finds the threads under a lock of their own, locks them, then locks the issue and reads it again. The table of locks in [agent runs](agent-runs.md) has a row for both.
- **Two threads instead of one (PR 5).** Two people who delegate at the same moment take turns under a lock on the threads of the issue. The second message joins the first thread.
- **Numbers (PR 1).** The counter has a row and a lock of its own, taken last and held until the issue is saved. So new issues wait only for each other, and a save that fails leaves no gap.
- **5,000 issues (PR 2).** Measure the first load and the board before adding a library that draws only visible rows.
- **Search (PR 4).** A passage now belongs to a page, an event, an issue, a comment or a project. Policy, check and triggers change together, and the quality test must not get worse.
- **An agent can publish by accident (PR 4).** Everyone sees an issue, also one written from an **Only me** thread. The descriptions of the tools say so, as `write_page` does for its readers, and an editor can set the tools to Ask.
- **Single keys (PR 2).** They must not fire in the editor, the chat, a dialog or the screen of a computer.

## Verification

Mira owns Forma, Ana is an admin, and Jay and Sam are members. Cleo is a public agent, and Scout is Jay’s private one. The prefix is `FOR`.

| PR  | Case               | Action                                                                                     | Expected evidence                                                                                           |
| --- | ------------------ | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| 1   | Numbers            | Create 20 issues at once from two browsers, and repeat one request                         | FOR-1 to FOR-20 without a gap or a double                                                                   |
| 1   | Same property      | Ana and Sam open FOR-1. Ana sets High, then Sam sets Low                                   | Sam sees High and that Ana set it. One line in the activity                                                 |
| 1   | Other property     | The same, but Sam sets the due date                                                        | Both are saved                                                                                              |
| 1   | Another workspace  | Open an issue of Forma by its ID and number from a second workspace                        | “Not found”, and no title or count anywhere                                                                 |
| 1   | Leaving            | Remove Sam, who has two issues                                                             | Both show no assignee and say why. What Sam wrote keeps the name                                            |
| 2   | Same result        | Filter High and assigned to me, group by assignee, switch to the board and reload          | The same IDs and counts each time                                                                           |
| 2   | Speed              | 5,000 issues, open the list, switch the layout and add a filter, 20 times each             | First row within 1.5 s and each change within 500 ms at the 95th percentile                                 |
| 2   | Keyboard only      | Create, assign, move and close an issue without a mouse. Press `C` in a chat and in a page | All of it works. In the chat and the page it writes a c                                                     |
| 3   | News               | Ana mentions Sam on an issue that Sam does not follow                                      | News for Sam, gone after opening it. None for Ana. The number in the rail does not change                   |
| 4   | Exact number       | Search `FOR-12`, which three pages also mention                                            | The issue is first                                                                                          |
| 4   | Meaning            | Ask an agent why the checkout is late. The reason stands only in a comment                 | It names the reason and links the issue                                                                     |
| 4   | Trash              | Put that issue in Trash and ask again                                                      | Neither search nor the agent finds it                                                                       |
| 5   | Delegate           | Jay gives FOR-12 to Cleo. A scripted model reads, comments and changes the status          | Jay stays assignee, In progress at once, one shared thread, one comment signed by Cleo, In review           |
| 5   | Private agent      | Jay gives FOR-13 to Scout, and Sam opens FOR-13                                            | Sam sees Scout as the agent and its comment, but no thread                                                  |
| 5   | At the same time   | Jay and Ana mention Cleo at once, 20 rounds, while Cleo comments                           | One thread, both messages, no deadlock                                                                      |
| 5   | Crash              | Kill the worker before and after a comment is saved                                        | Exactly one comment                                                                                         |
| 5   | Real model         | Ten small jobs on issues                                                                   | Read all ten. At least nine report on the issue, once, and none closes it unasked                           |
| 6   | Blocked            | FOR-2 blocks FOR-3. Close FOR-2                                                            | The marker on FOR-3 goes away and its status stays                                                          |
| 6   | Loop               | Make FOR-1 a sub-issue of its own sub-issue, from two browsers at once                     | At most one change is saved, and no loop                                                                    |
| 7   | One home           | Create Mobile launch, lose the answer and send it again                                    | One project and one page, the same from the project and the brain                                           |
| 7   | Hidden page        | Link a restricted page to the project and open it as Sam                                   | No title and no count of it                                                                                 |
| 7   | Progress           | Close all issues of one of three milestones                                                | One of three. The project stays open                                                                        |
| 8   | Objective          | Complete both projects of an objective                                                     | Two of two, and the objective stays active                                                                  |
| 8   | Health             | Post At risk for Billing v2                                                                | It appears under At risk and on its objective, with author and date                                         |
| 9   | Saved view         | Ana saves a view and Sam opens it                                                          | The same issues, and changing a filter there does not change the view                                       |
| All | Nothing else moved | The existing tests of pages, threads, inbox and search                                     | They pass without a changed expectation, except where an inbox entry or a search result can now be an issue |

- [ ] Run `pnpm run catalog` and `pnpm run verify` in every PR, `pnpm run test:db` and `pnpm run test:e2e` in all, and `pnpm run test:crashes` in 4, 5, 7 and 8.
- [ ] Drive each changed screen with verify-runhall as two people, also at 390 pixels. Attach pictures, and a recording of delegating an issue.

**Not verified yet.** That 5,000 rows stay fast without a new library, that the first load is small enough, and that a real model reports on the issue often enough. If it does not, the last answer of a run that began on the issue becomes the comment.

## Final step · Update and verify documentation

The last checklist of every PR, before it is marked ready.

- [ ] Compare the diff and what you saw with all documentation. Search for `issue`, `project`, `objective`, `primary project`, `Waiting`, `assignee`, `passage`, `inbox` and `search_pages`.
- [ ] PR 1: sections for work in the [architecture](README.md) and [direction](../DIRECTION.md), `AGENTS.md`, the root README and a new `issues.md` in the feature map of verify-runhall. Bring [WORK-1, 4, 10 and 11](../requirements/work.md) in line with the decisions: seven statuses, a person as assignee and an agent beside them.
- [ ] PRs 2, 3 and 9: Screens and Inbox in the architecture, WORK-10, [DEC-1 and DEC-8](../requirements/inbox.md), and `inbox.md` and `issues.md` in the feature map.
- [ ] PR 4: Search in the architecture, [MEM-10 and MEM-14](../requirements/company-brain.md), and `pages.md` and `agents.md` in the feature map.
- [ ] PR 5: the locks in [agent runs](agent-runs.md), [agents](agents.md), WORK-5, and `agents.md` in the feature map.
- [ ] PRs 6 to 8: WORK-3 and WORK-6 to WORK-9, which still describe several projects for an issue, and a new `projects.md` in the feature map.
- [ ] Keep older meeting notes and the wireframes as they are. Acceptance criteria stay Draft until the founder approves them.
- [ ] Render changed diagrams, run the link check in `pnpm run verify`, replay the changed feature files and attach the results. Open differences block the PR.
