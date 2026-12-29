# Projects, issues and calendar

```mermaid
flowchart LR
  A[New work or meeting commitment] --> B[Issue in company brain]
  C[Board or list] -->|Open| B
  D[Search or agent citation] -->|Open| B
  B --> E[Discussion, status and evidence]
  S[Workspace sidebar] --> P[Projects]
  S --> I[Issues] --> C
  P -->|Project issues| B
  P --> Q[Project home in the brain]
  Q --> R[Linked pages, meetings and customers]
  E -->|Update the same issue| B
  B -->|Mention an agent| T[Agent thread]
  T -->|Needs input| F[All thread owners]
```

## WORK-1 Track real work

Draft · First · [Source](../meetings/2026-12-25/decisions.md#work)

As a teammate, I want to switch between a board and a list of the same issues so I can see what is moving and open the work directly.

1. Both views show the same issue IDs and statuses, the person who is responsible and the agent that works beside them. The statuses are Backlog, To do, In progress, In review, Done, Canceled and Duplicate. Group by project to see each issue’s status within its project.
2. Opening a card or row goes straight to the issue. Deferring an inbox decision leaves issue status unchanged, and moving an issue never resolves a separate decision.
3. Keyboard and pointer changes appear in the board, list, company brain and originating meeting action. A concurrent edit shows the current value before allowing an overwrite.
4. Open Issues directly from the workspace sidebar. An issue without a project stays visible on the board and in the list.

## WORK-2 Plan time

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#work)

As an operator, I want tasks, meetings and recurring runs in one calendar so I can spot conflicts.

1. Filter by person, agent, function or project and restore the view from its URL.
2. Moving a scheduled occurrence preserves the series unless explicitly changed.
3. Show a meeting in the viewer’s timezone and preserve the original instant.

## WORK-3 Track objectives

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#work)

As a founder, I want the outcome behind every task so I can redirect effort.

1. An objective shows its outcome as a summary of one line, its owner, target date, latest update and the projects that serve it with their health. A project can serve several objectives and leads to each of them.
2. Completing every project of an objective shows two of two and leaves the objective active until someone closes it. Canceled projects do not count.
3. Changing direction updates affected briefs and records the rationale.

## WORK-4 Open and discuss a company issue

Draft · First · [Source](../meetings/2026-12-25/decisions.md#work)

As a teammate, I want a permanent page for each issue so people and agents can discuss it, follow dependencies and see what changed.

1. Creating an issue gives it a stable ID and link. Its page shows a title, description, status, assignee, priority, project, due date and labels. The assignee is a person, and an agent can work beside them. Renaming or moving it, or changing the prefix of the workspace, preserves the link.
2. Show comments, status changes and results in time order with author and time. A meeting commitment links to its source and stays with the person who made it until they delegate.
3. Split an issue into sub-issues and see how many are done. Follow a blocking relationship in either direction and distinguish it from a related issue. An open issue shows that it is blocked until the last issue before it closes. A duplicate names its original. No issue can lead back to itself. A linked GitHub issue has its own identifier and can be inspected as evidence.
4. Show issue properties beside the description and discussion. A priority change appears in activity. The project property opens that project. Previous and next controls navigate issues without returning to the board.

## WORK-5 Delegate with an agent mention

Draft · First · [Source](../meetings/2026-12-26/decisions.md#agent)

As someone working in an agent’s thread, I want to ask another agent for help and see the answer here.

1. Type `@` at the start of a message. Choose an agent both you and the current agent can use. Sending asks the current agent to hand over the work. Choosing a person in a Shared thread writes a note to them and starts no work. The choice identifies one recipient even when names match.
2. Each task gets its own thread and the instructions it needs. It keeps the audience of the original request. A public agent reads with its own roles. A private agent reads as its person. Both sign their own messages.
3. See each agent, task, current step and elapsed time. Open the task beside the chat to read and write there. Continue a paused task or stop it and everything it handed over. Stop in the main thread ends all its open tasks.
4. Results arrive together, once. If a task needs a person, the others report without it and the caller learns why it paused. Its answer comes once it finishes.
5. On an issue, choose an agent or name it in a comment. The assignee stays. The agent works in one thread for this issue, which the issue shows to whoever can open it. It reports with a comment, and a later mention continues the same thread. An edit and a mention by an agent start nothing.

## WORK-6 Bring project work together

Draft · First · [Source](../meetings/2026-12-25/decisions.md#work)

As a project lead, I want to see the customer, context and work in one place so my team can move between them without copying records.

1. Open Projects directly from the workspace sidebar. The same project opens from a linked customer or issue. A project can exist before its first issue.
2. Show the lead, status, summary, milestones, linked pages, meetings and issues. A customer project can include a contact and deal. An internal project needs no customer. The table of projects and the page of the company show which projects belong to it.
3. Overview has the project home and links to original records and web addresses. Removing a link leaves the original record intact. A private page cannot leak through a project title, preview, link or count.
4. Each project opens on Overview with health, lead, latest update, milestones and target date. Open Updates or the project’s Issues tab without losing the project. Its filtered board and the main Issues view open the same issue IDs.

## WORK-7 Create a project with a Brain home

Draft · First · [Source](../meetings/2026-12-25/decisions.md#work)

As a project lead, I want a shared place for project knowledge as soon as I create a project.

1. Create Mobile launch with a name and an optional summary, lead, target date or customer. Cancel creates neither a project nor a page.
2. Successful creation creates one project and one editable Markdown home in this workspace. The overview and Brain both open that same page. A retry of the same submission cannot create a second pair.
3. Link the existing Finance handbook from the project. Editing the handbook updates what both paths open. Removing the link leaves the handbook and other projects intact.
4. Renaming the project preserves its home ID and incoming links. Neither a link nor a project membership changes the page’s audience.

## WORK-8 Review progress across projects

Draft · First · [Source](../meetings/2026-12-25/decisions.md#work)

As a founder, I want to compare work across customers and internal projects so I can spot a project that needs attention.

1. All projects shows each project once with status, lead, health, progress, number of issues and target date. Missing dates stay unset.
2. My projects filters by lead. At risk shows the open projects whose latest update says At risk or Off track, with its author and date. A user who leads no projects sees an empty result and can return to All projects.
3. Opening Billing v2 shows the latest update, its author and date. Without one it says No update yet. Updates opens the history, in which nothing is changed or deleted. The next update corrects the last. Completing one of three milestones changes progress to one of three without closing the project.
4. Project issue counts and the project’s issue list use the same issue IDs. Progress leaves out canceled issues and duplicates.

## WORK-9 Organize issues across projects

Draft · First · [Source](../meetings/2026-12-25/decisions.md#work)

As a teammate, I want to put an issue into the project it belongs to, and move it later, without losing its discussion or status.

1. Create an issue without a project, assign one, or clear it later. An issue has at most one project. A sub-issue starts in the project of its parent.
2. Give BIL-42 a milestone of Billing v2. An issue can only have a milestone of its own project, and moving it to Northstar clears the milestone.
3. Grouping shows the issue once, under its project or No project. An issue that contributes to another project points to it through a related issue.
4. Changing or clearing the project preserves the issue ID, history, agent sessions and meeting evidence. A project of another workspace is refused. A project in Trash gives its issues back when it is restored.
5. An issue has the customer of its project. If the project has none, or there is no project, it has that of its deal, and without a deal it can have one of its own. A project and a deal of two customers cannot share an issue, and the refusal names both. Another customer for the project is that of all its issues at once, without a line in their activity. The project only covers the customer that is set on an issue, which counts again when the project has none or the issue leaves it. When somebody moves an issue and its customer changes with that, its activity says so.

## WORK-10 Filter and group the issue view

Draft · First · [Source](../meetings/2026-12-25/decisions.md#work)

As a teammate, I want to compare work by status or project without losing my selection when I change layouts.

1. From Issues, select Group by → Project, Customer or Due day. The board uses a column for each and the list a section. Dropping an issue on Today, Tomorrow or No day sets that, and a group of several days takes none. Switching back to Status restores status groups.
2. Filter by a project, a deal, any deal or none, a customer, High priority or My issues. Switching layouts preserves the filter, grouping and exact set of issue IDs. Clearing a filter keeps the grouping.
3. Open the board from a project’s Issues tab with that project selected. A filter with no matches shows an empty state and a way to clear it.
4. F opens the filter menu and the layout shortcut switches views outside editable fields. Pointer controls provide the same actions.
5. Save the filters, grouping, order and layout under a name. Everyone in the workspace finds the view in the panel with its count, and “Me” and “My issues” in it mean whoever looks. What someone changes while it is open is theirs until they choose Update view. When two people update it, the second one is told and keeps their changes.

## WORK-11 Update an issue in context

Draft · First · [Source](../meetings/2026-12-25/decisions.md#work)

As an issue owner, I want to change priority or status while reading the discussion so my teammates can see what changed.

1. Set BIL-42 from High to Medium. Activity records the actor, previous priority, new priority and time. Reopening from the list shows the new value.
2. Moving BIL-42 to In review changes its board column and the answer to a current status question. It leaves the linked release issue unchanged.
3. Previous and next follow the active result order. Closing returns to the same view and filter. Editing a comment never triggers issue navigation.
4. When two people change the same property, show the newer value and who set it, and save nothing over it. Changes to different properties are both saved. A retry cannot duplicate activity.
5. Choose the deal that an issue follows up. The issue then shows the customer and the contacts of the deal, and the deal shows the issue. A deal in Trash is on no issue until it is restored.
