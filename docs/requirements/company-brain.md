# Company memory for people and agents

```mermaid
flowchart LR
  A[Source revision] --> B[People, projects and claims]
  B --> C{Compatible evidence?}
  C -->|Yes| D[Current answer with citations]
  C -->|No| E[Show competing claims]
  E --> F[Record resolution] --> D
  H[Markdown home] --> I[Linked pages, meetings and issues]
  I --> B
  G[Issue history] --> B
  D -->|Open cited issue| G
```

## MEM-1 Remember the original

Draft · First · [Source](../meetings/2026-12-24/decisions.md#mem)

As a teammate, I want each fact tied to its origin so I can check what was actually said.

1. Ingest the same meeting twice and find one source, one entry per utterance and no duplicate tasks.
2. Open a citation to see the speaker, exact words, time or line, and source revision.
3. A later edit preserves the earlier version while retention allows it.

## MEM-2 Ask for a reason

Draft · First · [Source](../meetings/2026-12-24/decisions.md#mem)

As a new hire, I want to ask why a launch moved so I can act without interrupting the team.

1. Given a release moved from May 4 to May 11 for a billing fix, the answer names both dates, the fix and the supporting passage.
2. If no source mentions a reason, return the known date and state that the reason is unknown.
3. A reader can open the citation without losing the query.

## MEM-3 Separate past and present

Draft · First · [Source](../meetings/2026-12-24/decisions.md#mem)

As a delivery agent, I want the answer as of a date so I can reconstruct a decision.

1. A superseding decision changes the current answer while a query as of the prior day returns the old answer.
2. Ingesting an older email late never silently reverses the newer decision.
3. Two incompatible current dates show both sources as disputed until resolved.

## MEM-4 Bring context to the job

Draft · First · [Source](../meetings/2026-12-24/decisions.md#mem)

As an agent, I want the same evidence a teammate sees before I act so I can pick up existing work.

1. For a named objective, return relevant decisions, open promises, owners, recent changes and source links within the requested token budget.
2. For equal identities and scopes, the UI and agent API expose the same supporting source IDs.
3. If a required source is missing or stale, mark that field explicitly.

## MEM-5 Identify the right person

Draft · First · [Source](../meetings/2026-12-24/decisions.md#mem)

As an operator, I want aliases across tools joined so work follows the right owner.

1. A verified email and linked GitHub login resolve to one person.
2. Two people named Sam remain distinct until evidence or a correction identifies them.
3. Reversing a merge reattributes dependent tasks without duplicating them.

## MEM-6 Repair a mistaken memory

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#mem)

As a participant, I want to correct an interpretation once so future work uses it.

1. A correction records actor, explanation and affected claim without changing the quote.
2. New retrieval excludes the superseded claim as a current fact.
3. A running job using the old revision receives a change event and records whether it replanned.

## MEM-7 Learn from outside meetings

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#mem)

As a founder, I want to include docs, files and decisions made in chat so the brain covers asynchronous work.

1. An authorized file upload and a linked document both return passage-level results.
2. Renames keep the same record and a changed paragraph updates only its dependent claims.
3. Unsupported content appears as unindexed with a retry path.

## MEM-8 Follow changes

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#mem)

As a teammate, I want a catch-up since my last visit so I can resume a project.

1. Return only changed decisions, promises, blockers and outcomes for the selected project and time window.
2. A previously read item reappears when its owner or due date changes.
3. Following a project never broadens access.

## MEM-9 Recall how the company works

Draft · First · [Source](../meetings/2026-12-24/decisions.md#mem)

As a new agent, I want the current process with examples and exceptions so I can work the way this company does.

1. A question about refunds returns the effective procedure, its owner, exceptions and a cited example.
2. A one-off customer exception remains an example unless a source establishes a new general rule.
3. A superseded procedure appears only in history or when explicitly requested.

## MEM-10 Search precisely or by meaning

Draft · First · [Source](../meetings/2026-12-24/decisions.md#mem)

As a teammate, I want to search with an exact code or everyday language so I can recover context even when I forget the wording.

1. A literal issue identifier ranks the matching issue and linked discussion ahead of unrelated mentions.
2. Asking about postponed rollout finds a meeting that used the words “push back release”.
3. A person, project, date or source filter narrows results consistently for the web app and agent clients.

## MEM-11 Show what the brain is missing

Draft · First · [Source](../meetings/2026-12-24/decisions.md#mem)

As an operator, I want to see coverage so a gap in history cannot be mistaken for an absence of evidence.

1. For explicitly shared workspace sources, show the earliest recorded activity, last successful update and known gaps. Never expose private source metadata.
2. A source limited to thirty days marks older periods as unavailable in searches covering those dates.
3. An explicitly supplied workspace artifact removes the gap only for the recovered interval and does not duplicate citations.

## MEM-12 Remember work as it happens

Draft · First · [Source](../meetings/2026-12-24/decisions.md#mem)

As a teammate, I want everyday work inside the company workspace to become useful context without anyone curating a second knowledge base.

1. When a teammate explains a change in a workspace discussion, another teammate and an agent can find the explanation by project and follow it to the original message.
2. When a decision is resolved or a job completes, subsequent answers include the result and distinguish the human decision from the agent’s execution.
3. Connecting an account, running a private lookup or authorizing a personal assistant adds zero records, snippets or derived facts to shared company memory.

## MEM-13 Ask the brain in conversation

Draft · First · [Source](../meetings/2026-12-24/decisions.md#mem)

As a teammate, I want company search to run an agent query so I can ask follow-up questions without rebuilding the context.

1. The search box accepts a question, shows the workspace sources being checked and returns a cited answer or an explicit gap.
2. A follow-up keeps the relevant project, evidence and audience. Starting a new conversation resets the question.
3. I can open a source, prepared reply, related agent or task. Asking alone never dispatches that task or sends the reply.

## MEM-14 Retrieve issues as company knowledge

Draft · First · [Source](../meetings/2026-12-24/decisions.md#mem)

As a teammate, I want people and agents to find issues in the company brain so a question about a blocker leads to the work and its history.

1. Find the same issue by ID, title or a question about its contents. Search, cited answers, the board and the list open one record without requiring a second knowledge entry.
2. After a comment or status change, a current answer cites the updated issue and attributes the change. A question about an earlier date uses the history as of that date. Completed issues stay searchable.
3. People and agents see only permitted evidence. Linking an external issue never imports unrelated account data. Private thread contents stay out of shared answers and excerpts.

## MEM-15 Explore the knowledge graph

Draft · First · [Source](../meetings/2026-12-24/decisions.md#mem)

As a teammate, I want to explore relationships between people, projects, meetings, decisions and issues so I can discover context before I know what to ask.

1. Open Graph from the brain. Focusing a project highlights its neighbors. Reset returns to the workspace overview. Ask the brain remains available from the page sidebar.
2. Follow a relationship to its underlying record. The issue ID, citation and revision match the board and search result.
3. Filter nodes and edges by current access before computing layout, counts or previews. A private thread or a second workspace reveals no title, relationship or placeholder.

## MEM-16 Organize linked Markdown pages

Draft · First · [Source](../meetings/2026-12-25/decisions.md#mem)

As a teammate, I want to organize our knowledge by editing linked pages so people and agents can find the same material.

1. Opening the brain lands on the workspace home page. Its default Meetings and Issues links open the existing records. Ask the brain starts a conversation from the sidebar.
2. Edit Markdown, save it and follow a link from the rendered page or the sidebar. Type `/page` to add a page below the open one, with a link to it that shows its current title. A new page appears in the sidebar at once and saves by itself. Undo and History lead back to earlier text, and an earlier version can be restored as the newest.
3. Links can point to an existing page without duplicating it. Drag pages in the sidebar to order them or put one below another. A page cannot go below itself, and a circular link cannot produce an infinite sidebar. A page ends with its parent page and the pages its text links to, and agents that read it get both. Pages outside the reader’s access stay hidden.
4. A new project has a linked home using the same Markdown editor. Follow a link back to its project without creating another copy.

## MEM-17 Recover a deleted page

Draft · First · [Source](../meetings/2026-12-25/decisions.md#mem)

As a page editor, I want to recover an accidental deletion without exposing its contents while it is in Trash.

1. Move Finance handbook to Trash from its page menu. Normal navigation, project resources, graph, search and agent answers stop exposing the deleted page immediately.
2. Trash shows the remaining time to authorized readers. Restore within 30 days recovers the same page ID and links. Apply current membership and access restrictions before returning content.
3. At expiry the page cannot be restored. An old link reveals no title or text. Deleting a parent does not delete independently linked pages.
