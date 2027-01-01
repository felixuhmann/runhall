# Architecture for review

## Present scaffold

```mermaid
flowchart LR
  Web[React and Vite+] --> Shared[Shared contracts]
  API[Hono] --> Shared
  API --> DB[Database package]
  Worker[Worker, same package as the API] --> DB
  DB --> PG[(PostgreSQL)]
  Web -. HTTP boundary .-> API
```

Arrows show intended package boundaries. The [foundation](README.md#foundation), [shared pages](README.md#shared-pages), [model connections](README.md#model-connections), [questions on a worker](README.md#questions-on-a-worker), [private agents](README.md#private-agents), [public agents](README.md#public-agents), [tasks](README.md#agents-work-together), [skills](README.md#skills), [learning](README.md#learning) and [computers](README.md#computers-of-agents) are implemented. No deployment or scheduler exists.

The code has one folder for each business area, and inside it one file for each layer. The [structure of the code](code-structure.md) says what goes where and how tools check it. The plans beside this document, such as [sales](sales.md) and [issues, projects and objectives](work.md), name files as they were when each step was built.

The frontend uses React Router, TanStack Query, nuqs, React Hook Form with Zod resolvers, and [default shadcn components](README.md#screens) on Tailwind. The API has a Hono entry point and Better Auth installed. Prisma 7 is pinned to its migration workflow. Prisma 8 replaced those CLI commands. Strict TypeScript checks the packages separately. Fallow 4 uses the renamed flag `--fail-on-findings`.

## Folders of the web app

`apps/web/src/features` has one folder for each area of the product, and each has the same folders inside. A folder exists only when it has a file.

| Folder                  | Holds                                                                           | May also use                                   |
| ----------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------- |
| `screens/`              | One component for each address. It reads the address and places components      | Components and hooks of every feature          |
| `components/`, `hooks/` | What only this feature uses                                                     | `parts/`, `api/` and `model/` of every feature |
| `parts/`                | Components and hooks that other features use too                                | `parts/`, `api/` and `model/` of every feature |
| `api/`                  | `queries.ts` and `mutations.ts`: requests, and what an answer does to the cache | `api/` and `model/` of every feature           |
| `model/`                | Plain functions with their tests: rules, wording, addresses                     | `model/` of every feature                      |

Every folder may use the shared ones, which know no feature: `components/ui` from shadcn, `components/common` with our own building blocks, `hooks` and `lib`. `app` starts the web app, holds the routes and the sidebar, and may use everything. Nothing imports `app` or a screen. When another feature needs a private file, move it to `parts/`. A hook takes what it needs as a parameter and never imports a component. Fallow and Oxlint check this.

## Screens

Every screen is built from [shadcn](https://ui.shadcn.com) components in their default theme. They sit unchanged in `apps/web/src/components/ui`, so the shadcn command line can update them. The one exception is the toaster, which is fixed to the light theme. Lint refuses restyling them elsewhere, except in the three parts below. Text is set in Inter and code in JetBrains Mono.

- **The sidebar** in `app/shell` is a rail with one icon for each area, and a panel with what the open area holds. The panel lists pages only in Company brain. In Agents it always lists every agent. Those that someone can only change stand at the end and lead to their settings. Issues leads to My issues, Active, Backlog and All, to the [saved views](README.md#saved-views) under Views, each with its count, and to Trash. Projects leads to All, My projects and At risk, to Objectives and to Trash. Sales leads to Deals, Companies and Contacts, each with those of one’s own, and to Trash. A saved view of issues brings its own layout, grouping and order. The others keep those of the view before, and let go of its filters. Connections lists skills, MCP servers and plugins.
- **The threads** stand on the right of everything in Agents, those of the open agent or of all. An active one has three lines, as in T3 Code: its agent and how long ago or what goes on, its name, and who sees it with the icon of its model. People and the names of its owners mean shared, a lock means Only me. Snooze, Settle and a `…` menu take the place of the time under the pointer and by keyboard. On a touch screen Settle and `…` always show, and `…` has Snooze. Snoozed and Settled are closed groups with one line for each thread. The newest activity comes first, but every row stays where it is while someone points at the list or moves through it. The place of one that leaves stays empty until then, and a new one waits while someone is in Snoozed or Settled. An open thread that is older than the loaded ones stands at the end. The [routines](README.md#routines) of an agent stand above its threads, each with its times and a switch. A thread opened from All agents has an address of its own, `agents/threads/:conversationId`, and **Open agent** leads to the same thread with its agent.
- **An edge** in `components/common/panel-edge.tsx` resizes both, the [computer](README.md#computers-of-agents) and a [routine](README.md#routines), by dragging or with the arrow keys. `hooks/use-panel.ts` keeps the width of each and whether it is hidden in the browser. About 400 pixels stay for the chat. When there is less room, a panel shows narrower than someone made it, and gets its own width back in a wider window. Opening one of these two folds the threads, and closing it brings them back. Until then, **Show threads** opens them over the screen. Without room for the chat and the computer, and below 768 pixels, the computer stands over the window. Below 1024 pixels **Threads** in the bar opens the threads over the screen, and All agents shows them in the middle.
- **The chat** in `features/chat` runs on [assistant-ui](https://www.assistant-ui.com), which handles scrolling, the composer, Stop and Copy. The conversation from our API stays the only record. `messagesOf` in `features/chat/model/messages.ts` turns it into messages.
- **The page editor** in `features/editor` runs on [Tiptap](https://tiptap.dev) and is ported from [Scribe](https://github.com/felixuhmann/scribe). A page opens in it straight away and stays Markdown in the database. Blocks nobody touched keep their exact text. An [issue](README.md#issues) uses the same editor with fewer tools. Command or Control, Shift and P lists every command.

| What a person needs    | Where it always is                                                                                                                 |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Going somewhere        | The rail, the panel beside it and the threads, or Search with Command or Control and K                                             |
| Where they are         | The bar at the top, left. A page shows the pages above it                                                                          |
| The main action        | The bar at the top, right                                                                                                          |
| What a list shows      | Below the bar: filters, grouping and order on the left, the layout on the right                                                    |
| What a team added      | [Fields of their own](README.md#fields-of-your-own) stand last in the properties and in the filter, up to three in a table         |
| Rarer actions          | A `…` menu beside the thing they act on. Destructive ones are red and ask first                                                    |
| Adding something small | A dialog, such as an invitation, an issue, a project, a company or a model connection. A page has a screen of its own              |
| What an icon does      | A tooltip, under the pointer and with keyboard focus, with the keys that do the same. `IconButton` and `IconLink` ask for the name |
| The result             | A toast at the top, away from Send and below the buttons of the screen. An error stays next to what caused it                      |

`Screen` in `apps/web/src/components/common/screen.tsx` draws the bar and the content column. The same folder has the other parts that several screens share, such as `CreateForm` for a new thing, `SearchPicker` and `SearchDialog` for choosing from a list, `FilterMenu` and `ActiveFilters`, `NameCell`, `GroupHeader` and `ListCard` for lists, and `TrashList`. Look there before you build one.

Each form names what is not saved in it with a `LeaveGuard`. One `LeaveBlocker` above all screens holds back links, Back and closing the window. It saves what saves itself and asks once about the rest, also about what stands behind an open dialog. Closing a dialog asks only about its own words. A draft knows the records and the dialog around it, which `Shown` and `FormDialog` tell it, so nothing depends on what else is open or came later. A record that is gone stays on the screen only for words written on it. While a form is on its way nobody can take it back, so its dialog stays open until the answer comes. `FormDialog` does that for every dialog with such a form.

A change that makes or sends something goes through `useOneAtATime` in `hooks/use-one-at-a-time.ts`, such as an invitation or a new page. It takes no second one until its own answer is here, so Enter twice sends once. Two others need no such care: a change with an ID from the browser, because the server knows a repeated request by its ID, and a change that sets a value.

## Foundation

The founder approved building this slice on 25 December 2026. It covers sign-in, workspaces, isolation, teammates, permissions and the application shell. The [decision record](../meetings/2026-12-25/decisions.md#foundation-slice) lists the choices still open for review.

**Identity belongs to the installation.** Better Auth owns `user`, `session`, `account` and `verification`. It knows nothing about workspaces. One `installation` row names the admin and says whether sign-ups are open. The first person to confirm an address claims it. After that, creating an account takes an invitation unless the admin opens sign-ups. People sign in with an email address and password, once they have confirmed the address. Its organization plugin is not used, because it keeps one active organization per session and two tabs must be able to show two workspaces.

**The workspace is the tenant.** `workspace`, `membership`, `invitation` and `workspace_event` carry a workspace ID and use row-level security. Every connection runs as `company_app`, a role that cannot bypass those policies. `inScope` in `packages/db` opens a transaction with the acting person and one workspace. Without it, tenant tables return nothing. A table added later without a policy fails `pnpm run test:db`.

**One gate for each request.** A workspace request names its workspace in the URL. In a single transaction, the API opens the scope, reads the caller's current membership, checks the action and does the work. Changes to people or ownership lock the workspace row first, so two of them never interleave. A missing workspace, someone else's workspace and a revoked membership all return the same 404.

**Structure rules out the bad states.** `workspace.owner_id` references a membership, so exactly one owner exists and that person cannot be removed. Accepting an invitation deletes it, and accepting again returns the existing membership. An invitation belongs to the membership of the person who sent it, so it ends when that person is removed or loses the admin role. `workspace_event` can be added to and never edited.

**Limits.** Better Auth limits sign-in, sign-up and reset attempts per client address. `hono-rate-limiter` limits the emails one signed-in person can send to others, to 30 an hour. The same person gets at most 5 of each kind an hour, where the kinds are an invitation, an invitation sent again and a password reset. Both count in the memory of one API process, so a restart clears them and a second process would count separately. `pnpm run dev` turns both off.

**Answers do not reveal accounts.** Signing up, failing to sign in and asking for a reset take at least half a second, because the server does more work when an address has an account.

**One account per browser.** Windows of one browser share the session. Signing in or out in one tells the others, and they drop everything cached for the previous account.

**Deleting a workspace is one statement.** Everything in a workspace belongs to its row and goes with it. Only the owner may delete it, and the database enforces that too. There is no copy to restore from.

**One contract.** `packages/shared` defines each endpoint's method, path, input and output, plus the table of roles and permitted actions. The API and the web client both read it.

## Shared pages

The founder approved building this slice on 25 December 2026. It covers Markdown pages that a workspace can write, restrict, search, delete and restore. The [decision record](../meetings/2026-12-25/decisions.md#shared-pages-slice) lists the choices still open for review.

**A page is an identity. Its words are revisions.** `page` holds the parent, who can read it, when it went to Trash and the number of its current revision. `page_revision` holds a title and a Markdown body with an author and a time, and its text never changes. Saving adds a revision and moves the number, so the current text exists once.

**The editor saves as someone writes.** For ten minutes from where they began, each save takes the place of their last one, and the replaced revision is deleted. After ten minutes, or when someone else saves, a new version begins. The first version always stays. An agent begins a new version with each run. A citation that must last therefore needs its own copy of the text or a revision that is no longer current.

**An earlier version can be restored.** That saves its title and text as a new version, never in place of the last one, so what the page said until then stays in the history. It takes the place of the version that was current when someone opened the old one. If a newer one came since, the screen says who saved it and asks again.

**AI helps with writing.** After a pause in typing, the page asks the default model how the text goes on, and Tab takes the suggestion. Ask AI changes a selection as told and shows the change before anything happens. Both send page text to the chosen model and count for the person who writes, toward [their budget and that of the provider](README.md#long-questions). A request that was cut off is not counted, because no charge was reported. `AI on` below the text turns it off in that browser.

**Every workspace has one home page.** It has the same ID as the workspace. The database refuses to restrict it, delete it or give it a parent.

**The server chooses the ID of every other page.** An ID therefore never returns after its page is deleted, so an old link cannot lead to someone else’s page. A new page exists as soon as someone asks for one. It starts empty and saves like any other. A page added below another one starts with its readers, and a page at the top level is open to everyone. If the answer gets lost, an empty page stays in the list.

**The database decides who can read a page.** A page is open to everyone in the workspace, or to selected roles and people. Row-level security applies that rule to pages, revisions and reader lists, so a query that forgets it returns nothing extra. A reader is a membership, and so is everyone in a role, so removing a person removes them from every page and role. The workspace owner can read every page, which means no page can be left without a reader. Admins get no such exception. Earlier versions follow the same rule as the page, so letting someone in also shows them what it said before. The Visibility menu says so.

**Roles for reading are separate from owner, admin and member.** `read_role` names a group such as Finance, and `read_role_member` holds its people. A role grants reading of the pages opened to it and nothing else. Owner, admin and member still decide what someone can change in the workspace. Only the owner manages roles, because an admin could otherwise join one and read pages that are closed to them. The database enforces that too.

**A change of access names the access it started from.** If someone changed it in between, the second change is refused, so it cannot let a removed reader back in. Repeating a change that already happened succeeds and records nothing.

**The sidebar follows parents, never links.** A page has at most one parent, and an order among the pages beside it. Anyone who can read a page can move it, by dragging it in the sidebar or with `Move to…` in its menu. Moving changes neither its text nor its readers. Home stays first. Two moves cannot run at once, and the server refuses to put a page below itself, also when a page in between is hidden from the person who moves it. A page whose parent the reader cannot see appears at the top level.

**A link to a page can follow its title.** `/page` in the text adds a page below the open one, links to it and opens it. Dropping a page from the sidebar into the text links to it too. That link is stored as `<page:ID>` and shows the title the page has now. A reader without access sees `A page you cannot open` instead. A link with words of its own has `page:` and the page ID as its address. It survives a rename and tells a reader without access nothing beyond the words its author typed.

**A page ends with its relations.** Below the text stand the parent page and the related pages, which are all pages its saved text links to. They are read from the text each time, so nothing is stored twice. Links may go in circles. An agent gets the same two lists when it reads a page. A page the reader cannot open is left out of both.

**A save names the revision it started from.** If someone saved in between, the second save is refused and the writer keeps their text. Repeating a save that already happened changes nothing.

**Writing and leaving take turns.** Saving or creating a page holds a shared lock on the workspace and checks membership under it. Removing a person needs the same lock alone, so nothing they write lands after they are gone. People who write at the same time do not wait for each other.

**Markdown has a budget.** Some short texts take the parser minutes or overflow the stack. A single pass estimates the work before parsing, and text beyond the [limits](../../packages/shared/src/markdown-cost.ts) appears as it was written. The estimate covers the slow shapes known today, found by hand and by a random search. An unknown one could still be slow. Any other failure while drawing a screen stays inside that screen.

**Trash lasts 30 days.** A page in Trash leaves the sidebar, search and its own address at once. Moving one there saves its text first, and it stays when that fails. Restoring brings back the same page under its present access rule. After 30 days no query returns it, and an hourly job deletes the rows. Child pages stay where they are.

**Pages are found by words and by meaning.** [Search](README.md#search) describes how, for pages and threads.

## Issues

The founder approved building [issues, projects and objectives](work.md) on 27 December 2026. All of its nine steps are built: issues with a status, a priority, an assignee, an agent, a due day and labels, their activity and Trash, shown as a list or a board with filters, comments with news in the [inbox](README.md#inbox), search, the tools of agents, agents that [work on an issue](README.md#an-agent-works-on-an-issue), sub-issues and relations, [projects and objectives](README.md#projects) with their updates, and [saved views](README.md#saved-views). Everyone in the workspace sees and changes every issue.

```mermaid
flowchart LR
    B[Browser] -->|"every 5 s: what changed since the cursor?"| L[List of issues]
    L -->|changed issues, IDs in Trash, next cursor| B
    B -->|"priority: from None to High"| C{Is it still None?}
    C -->|yes| S[Save it with a line in the activity]
    C -->|already High| D[Nothing to do]
    C -->|someone chose another| R[Refuse, and show what they chose]
```

**A number belongs to the workspace.** `issue_counter` holds the last one. New issues take turns until each is saved, so numbers have no gaps and never repeat, and nobody is overtaken. The browser chooses the ID, so a repeated request finds the issue it already made. An address holds only the number, `/issues/12`. Admins can change the prefix in Settings, and every link still opens.

**A property is saved alone, and a change names the value the person saw.** Changing the priority never touches the due day someone else sets at that moment. If the same property has another value by now, nothing is saved. The screen shows that value and who chose it, and never tries again by itself. A menu keeps the value it opened with, also when a newer one arrives while it is open. When the person has gone on to another issue by then, a toast names the issue and says the same.

**Title and text work like a page.** They are revisions with the same ten minutes, and a save names the revision it began from. Both screens share the saving, the notice about a newer version and the editor. When something newer arrived while a change was on its way, the answer to that change is not shown and the screen loads again. That goes for a page or an issue that went to Trash meanwhile too. In an issue the editor leaves out the toolbar, Ask AI, suggestions, new pages and relations.

**The activity is read, not written twice.** `work_event` holds each change of a property and each move to Trash and back, in the transaction that makes it. Creating an issue and changing its text come from the revisions.

**Comments stand between the changes, in the order of time.** A comment has replies one level deep, which stand below it. It is Markdown and names a teammate as `<person:ID>` and an agent as `<agent:ID>`, so a new name shows everywhere. `@` in the box offers teammates and agents, and of two with one name it writes the email, or who can use the agent, too. If that is the same as well, they have numbers in the order in which they were made. A mention is what was chosen in the menu and still stands there unchanged. A name that someone types, changes or pastes is only words. Only its author changes or deletes a comment. A change shows **Edited** and is no news. The comment keeps whom it named when it was written in `named`, and they hear of it whatever the words say later. A deleted comment loses its words, and its place stays only while it has replies. The browser chooses the ID, so sending again after an error makes no second one. Changed words are always another comment. So someone who corrects a comment after a lost answer can have two, sees both and deletes one, and nobody loses words they have read. Words that are not sent stay in their box, and leaving asks first.

**Following decides who hears more.** Whoever creates an issue, is assigned, comments or is mentioned follows it from then on. **Follow** and **Following** beside the activity change that, and nothing but **Follow** brings back someone who stopped. Followers hear of comments and of closing. An assignment and a mention always reach the person they are for, and nobody hears of what they did themselves. A card dropped on someone is an assignment too. A comment changes nothing in a list, on the board or in a filter.

**News have a number, not a time.** Under the lock of the issue, `issue.news` goes up by one for each comment, assignment and closing, and the item keeps that number. `issue_follower.seen` holds the number up to which someone has seen them. So a comment that waited for another one is never missed. An issue comes with its number from the same moment of the database, and a visible window sends exactly that one back.

**The list asks only for what changed.** The browser loads the short form of all issues once. After that it sends the cursor of its last answer every five seconds. The cursor is a transaction ID and not a time, because a transaction can commit long after it began. A trigger writes the ID of the transaction to every changed issue, and the next cursor is the oldest one still open. So a slow save is never missed, and an issue that comes twice replaces itself. After a day the browser loads everything again. The lists, their counts and the previous and next issue all come from this one result. A renamed person changes no issue, so the names of members come from the list of people.

**One function decides what a list shows.** `arrange` in `packages/shared/src/issues/arrange.ts` filters, groups and orders the short forms. The list, the board, the counts and the previous and next issue all use its result, and agents filter with the same code. `matchesAll` is its check of the filters alone, and `namesIn` holds what people and labels are called. A view is a filter like those a person adds, and an issue has to fit both. An issue that someone adds starts with what all of these filters leave no choice about, so High or Low gives it no priority. It never starts with an agent, because that would start work. `me` stays `me` in the address, so a link means the same for everyone. Overdue and Due this week count days in the time zone of the workspace, and so do the groups by due day: Overdue, Today, Tomorrow, This week, Later, No day and Closed. Dropping an issue on Today, Tomorrow or No day sets that. The other groups stand for several days, so they take none and have no `+`. The address holds the view, the filters, the grouping, the order and the layout. What is not in it is as usual, and a word it does not know is left out.

**A label is part of the short form as an ID.** The names come with every answer, always all of them, so a renamed label changes no issue. [Companies](README.md#customers) and [deals](README.md#deals) have the same labels. Adding and removing a label writes a line in the activity with the name it had then. Two people who add different labels both succeed. Moving a card from one label to another replaces only that one. Renaming and deleting a label lock the workspace. Deleting takes it off every issue, company and deal in the same transaction, and the question before counts all three. The trigger sees only changes of the issue row, so `touch` in `modules/issues/issues.repository.ts` names the issues whose short form changed without it.

**The customer of an issue is that of its project, then of its [deal](README.md#follow-ups), then its own.** `customerOf` in `packages/shared/src/issues/customer.ts` is the only place that knows this order, for the server, the browser and agents. The list brings the company of each project and deal once, so another customer for one of them changes no issue and writes no line on one, and every open list shows it with its next answer. `company_id` of an issue is its own value. A project or a deal only covers it, so moving the issue or anything that happens to them never writes it. A line in the activity says when somebody’s change to an issue gave it another customer, also by moving it. While the project or the deal gives a customer, a request for another one is refused with the reason, and the same one stores nothing. A company in Trash is shown nowhere and comes back when it is restored, because the reference stays. Once it is deleted for good the reference is empty.

**The order by hand is text.** `position` holds digits and is compared as text, so there is always room between two issues, also when two people drop into the same gap at once. Without one an issue stands by its number, the newest first. A dragged card lands above the next one whose middle is further down, so the space between two cards counts too. On the header of a column it goes to the top. The last person to place an issue wins, and that writes no line. A drop into another group sends the place together with the change, and both are saved or neither.

**Nothing moves before the server has answered.** A dropped card stays grey where it was. Several issues are changed one by one, each with the value the person saw. Afterwards only those that someone else changed stay selected, and a toast that stays open names what happened to each. A change that got no answer is sent once more, because one that was saved already counts as saved. A refusal is never sent again. An issue that leaves the list is no longer selected. While someone puts on labels, everything stays selected. A list, a key and the screen of an issue all send a change with `useIssueEdits`, also of a parent or a relation. `changes` in `model/changes.ts` names what a menu, a key and the bar of a selection can change.

**Only some rows are drawn.** A list begins with 100 and a column with 50. On a board, the columns after the eighth draw no card until they come near, because there can be one for each customer. More follow when the end comes near, with **Show more** or as `J` moves on. Counts are always of everything. `pnpm run test:speed` measures it with 5,000 issues, about 10,000 relations, 200 projects, 200 deals and 1,000 companies.

**An issue points to others, and each relation is stored once.** `issue_relation` leads from a sub-issue to its parent, from an issue to the one it blocks and from a duplicate to its original. Of two related issues the smaller number points to the other. An issue has one parent and one original, which the database checks. Adding or removing a relation writes a line in the activity of both. Trash keeps relations and hides them, so until the issue is restored only the API can remove one to it. They are deleted with the first of the two issues.

**No issue leads back to itself.** That goes for parents, for what blocks what and for duplicates. Two changes that share no issue can close a loop together, so a change to a parent or a relation takes the workspace alone. The second one sees the first and is refused. A status takes turns only with changes to its own issue, also when it removes an original, because removing closes no loop.

**Marks are counted, never stored.** In the list an issue says only where it points, as `parent` and `pointsTo`. Read alone it brings `relations`, which are both directions with title and status. The browser has all issues, so `tiesIn` counts how many sub-issues are done and finds what still blocks an issue. It does so before any filter, so a row and a card show the same marks whatever is hidden. Canceled ones and duplicates do not count. **Blocked** goes away when the last open blocker closes, and the status stays as it is. Closing all sub-issues does not close their parent. `progressOf` in `packages/shared/src/issues/status.ts` counts for the screen and for agents. The narrower a list, the less a row shows beside its title: first the number of labels in place of their names and **Blocked** as a sign alone, then neither labels nor the day. A new sub-issue starts with the priority of its parent and without its labels.

**A duplicate closes with its original.** **Duplicate of** also sets the status to Duplicate, but only from the status the person saw. Any other status removes the original again, whichever it is by then. The status alone can be chosen without naming one. Dropping a card and changing several issues do the same as choosing the status.

**Who leaves loses open issues only.** Removing someone clears them from every open issue, also in Trash, with a line in the activity that says why. A closed issue keeps the name. Opening it again clears it. The question before removing or leaving counts them when it opens, and nobody can go ahead before the number is known. Those in Trash are not in it. Assigning and removing take turns under the lock of the workspace.

**Trash works as for pages.** An issue there leaves the lists and the counts at once. Its address says so and offers to restore it. Moving one there saves its text first, and it stays when that fails. Whoever still has unsaved text in it can restore it from there. After 30 days no query returns it, and the hourly job deletes it.

**Agents have five tools for issues.** `find_issues`, `read_issue`, `create_issue`, `change_issue` and `comment_on_issue` are On for every agent, and an editor can set the three that write to [Ask](README.md#questions-and-approvals). An agent names an issue as people do, `FOR-12`, `#12` or `12`. A key with any other prefix, also one the workspace had before, is refused with an example of how keys look now, because it could be of another tracker. A click, a drop on the board, a change to several issues and a tool share the part that works out a change and saves it. `change_issue` locks the issue, checks everything in the call and then saves all of it or nothing. It changes passages of the text, as `edit_page` does, so words that someone wrote meanwhile stay. It does not say which value it saw: its description tells it to read the issue first, and the activity names the value before. The issue and its comments are under the name of the agent, and a line leads to its thread for those who can open it. A step in a thread keeps the key and the title as they were when the agent saw or saved the issue. Everyone sees what an agent does here, also from an Only me thread. The description of the tool says so.

**Agents split and relate issues too.** `create_issue` takes a parent, and its priority, project, deal and customer unless the call names them, or they do not fit together. `change_issue` sets or clears the parent and adds or removes one relation, by the same rules as a click. `read_issue` names the parent, the sub-issues with how many are done, and the relations, all without issues in Trash. A call that touches a parent or a relation takes the workspace alone, also after an approval, and a refusal says why in a sentence. A card names each issue that the change adds or takes away, also the original that a new status removes. It compares those issues by ID when someone allows it. If one has another title by then or went to Trash, nothing is saved.

**An agent filters as people do.** `find_issues` takes the status, priority, assignee, agent, label, project, deal, customer and due day of the toolbar, and the order. The same code in `packages/shared/src/issues/{filter,order}.ts` reads both, so the same filter finds the same issues. An agent writes names, and a name that several people have stands for all of them. Only a project, a deal and a customer are named by their ID, because two can share a name. `any` is an issue with any deal. `none` is an issue without a label, unless a label has this name. `me` is the person it works for, and is refused in a shared thread of a public agent. With words, the filter comes before the search, so it finds a match behind any number of issues that do not fit. The answer has at most 20 issues and says how many there are. Labels go on and off by name, and all others stay. `create_label` makes a new one. An unknown name in the other tools is refused with the names there are.

**An agent comments as a person does.** `comment_on_issue` uses the same function as the screen, so followers and whoever is named hear of it, and assigning or closing by an agent is news too. The agent itself follows nothing. It names people as `@Ana` or `@Ana Rivera`. A name that several members have is refused, and an `@` before anything else stays as it is. The comment, its number, the news and the receipt of the call are one transaction, so a crash leaves exactly one comment. `read_issue` lists the newest 30 comments, the oldest first, and says how to read those before them. Each has an ID, which the agent gives to answer it.

**A link to an issue is `<issue:12>`.** It shows the status, the number and the title as they are now, on pages, in issues and in answers. It holds the number, which people and models read and addresses use. So it means another issue when someone copies the text into another workspace. Pasting the address of an issue makes such a link. The box for a comment is plain text, so an address of an issue or a page stays there as it is and becomes a link when the comment is sent. **Edit** shows the address again. Code stays as it was written, both ways. Agents are told to write this link too, so a thread shows how an issue stands today, not how it stood when the agent answered. The list of issues and the answer of a search carry the prefix they were read with, so both show a new one with the next answer.

### Saved views

**A saved view is a name and what the address of a list says.** There are views of issues and of [deals](README.md#deals), in one table. `saved_view` has the kind, which nobody can change, and one column with the built-in view it began from, the filters, the order and the layout, and for issues the grouping. `issueViewSettings` or `dealViewSettings` checks it by the kind. Everyone in the workspace sees, changes and deletes every view, and there is no Trash for them. `me` stays `me`, so My mobile bugs shows each person their own. The views of a kind come with every answer of its list, like labels, so the browser counts them itself. The Issues tab of a project has none, and agents have no tool for them.

| Address                  | What it shows                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------- |
| `?saved=ID`              | The view as it is now, whoever changed it last                                                          |
| `?saved=ID&edit=3&…`     | What someone made of revision 3. The rest of the address holds all of it, so others change nothing here |
| `?saved=ID`, but deleted | **This view is unavailable**, with the way to Active or Deals                                           |

**Only Update view changes it for others.** The first change to an open view writes the whole choice into the address. **Reset** goes back to the short one. Reloading, a copied address and the way back from an issue keep what stands there. `viewsOf` in `features/views/model/views.ts` is the one place that reads this, for both kinds, in the list, the panel and the screen of an issue or a deal.

**An update names the revision it began from.** If someone else saved other settings since, nothing is saved, the screen says so and the changes stay in the address. The same settings count as saved, so sending again after a lost answer is safe. A name has no revision, and the last one wins. The browser chooses the ID, so saving a view twice makes one.

**What a view began from can go like a filter.** It stands as **In Active** or **In My deals** before the filters, and **Clear filters** takes it away too. So an update can also make a view show more.

**What is deleted for good leaves every view.** The trigger `forget_in_views` takes a deleted label, stage, field or choice out of the filters, and orders by closing day when the field was the order. Otherwise the view would hide everything. That is a new revision, so an update that began before is refused. When a project, a person, an agent or a customer in a filter is gone, the view stays as it is, because most of them can come back. The filter says that it is gone, and someone can remove it. An address with changes that nobody saved keeps a deleted label, stage or field too, and says so.

### An agent works on an issue

```mermaid
flowchart LR
    A[Agent: from None to Cleo] -->|"Work on FOR-12."| Q{Has the agent a thread<br/>of this issue?}
    M["Comment: @Cleo the total is wrong"] -->|the whole comment, once| Q
    Q -->|no| N[New thread, Work on FOR-12]
    Q -->|yes| E[Next message in it]
    N & E --> W[The agent works]
    W -->|comment_on_issue, In review| I[Issue]
    W -->|question or approval| B[Inbox of the owner]
```

**The agent stands beside the assignee.** `issue.agent_id` is a property like the others. Choosing an agent sends “Work on FOR-12.” and moves an issue in Backlog or To do to In progress. The assignee stays. Whoever chose it follows the issue from then on. Another agent or none stops nothing: **Stop** is in the thread. Deleting an agent takes it off its issues, with a line in the activity.

**A mention sends the comment.** When a person names agents in a new comment or a reply, each of them gets the whole text once, and no property changes. A name that was deleted before sending starts nothing. Editing a comment and what an agent writes start nothing either, so two agents cannot keep calling each other. The box offers no agents while someone edits, and keeps those the comment names.

**One thread for each issue and agent.** `conversation.issue_number` names the issue. With a public agent everyone shares the thread. With a private agent each person has their own, in **Only me**. A partial unique index keeps it that way. The issue lists the threads below its properties, with the agent, the state and the time, only for those who can open them. The bar of the thread leads back to the issue. Everyone sees which agent works on it and what it wrote.

**It works on the model of the agent**, also when the person last picked a device for this agent, because whoever gives work here chooses no model. A thread with a public agent is Shared and never runs on a device. In one with a private agent, its person can pick a [device](README.md#turns-on-a-device) as in any **Only me** thread, and comments then go on there. When that model is gone, a Shared thread goes on with the one that the agent has now. One of a person refuses until they pick another, because work never moves from a device to the company by itself.

**It is sent or it is not.** The choice or the comment, the thread, the message and the job are one transaction. A budget that is used up, an agent without a model or one that the person cannot use refuses all of it. An agent that is already at work only gets the words. When its model goes away meanwhile, its thread pauses and says so, as any other. The words stay in the box and the screen says why. A choice that already holds counts as saved and sends nothing, and a repeated comment is recognised by its ID, also when its words changed. The text of the issue is saved first, so the agent never reads an older one. When that fails, nothing starts.

**Nobody starts work by accident.** Choosing an agent has no key, a card cannot be dragged to another agent, and a change to several issues does not offer it. An agent has no tool to choose one.

**The agent reports with a tool.** Only a thread of an issue has the instructions for this: title and description say what to do, ask in the thread, report once with `comment_on_issue`, use In review when a person should look and close nothing unasked. `flag_result` does nothing here, because the comment is news already and the result would arrive twice. While the issue is in Trash its threads are like any other, and `flag_result` brings the result to the inbox. Nothing copies its answers, so a private exchange never lands on the issue.

**People take turns, the worker does not wait for them.** Whoever gives work takes one advisory lock for the threads of the issue, so the second finds the thread that the first began. The [order of locks](agent-runs.md#handing-over-work) has the rest.

## Projects

A project is work with an outcome and an end. It has a name, one line of summary, a lead, a status, a start and a target day, milestones, links and a page as its home. Everyone in the workspace sees and changes every project. They look alike in the browser and for agents.

```mermaid
flowchart LR
  P[Project] -->|is_home, made with it| H[Page, its home]
  P --> L[Links to pages and web addresses]
  P --> M[Milestones, by day]
  P --> U[Updates, the newest is its health]
  O[Objective] -->|is served by| P
  O --> U
  I[Issue] -->|one project or none| P
  I -->|one of the same project| M
  P -->|one customer or none| C[Company]
```

**The home is an ordinary page.** It is made in the transaction of the project, at the top level and open to everyone, and is one of the links of the project. After that both go their own way. Renaming, moving or restricting the page changes nothing about the project, and a project in Trash leaves its page. The browser chooses the ID of the project, so a request that is sent again finds the project it already made, before anything else is checked.

**A link to a page is there only for those who can open the page.** The policy of `project_link` asks the policy of the page. So neither the title nor the number of links says that there is another one, for people and for agents. The card of an agent that links a page shows the ID and not the title, because not everyone who sees the card can open the page.

**A change names what the person saw,** as for issues. The name and the day of a milestone count apart. What is so already counts as saved. After a refusal the dialog shows what stands there now, and only the next try after that replaces exactly this value. A milestone that someone deleted meanwhile is not made again. A web address that someone linked meanwhile keeps its title, and the dialog names it. The dialogs ask before words are lost, stay when the project goes to Trash and do not close while they save. A new issue can then be created without the project or in another one. Everything that writes a project takes the workspace alone, so no lead leaves and no issue gets a milestone while that is deleted. The activity has the changes of the project itself. It says nothing of links and milestones, because a link can be hidden.

**An issue has one project, and a milestone only of that one.** Both are one value, `assignment`, and are compared as one. Another project clears the milestone. A foreign key over workspace, project and milestone keeps the pair right, and a check refuses a milestone without a project. A new sub-issue starts in the project of its parent, without a milestone. All projects travel with every answer about issues, as labels do, so a new name reaches every list without changing an issue.

**A project has one customer or none,** which is any [company](README.md#customers), and its issues have the same one. In a project without one each issue can have that of its deal or its own. A project and a deal of two customers never share an issue. The project names the main contact below its properties, and the table has a column for the customer. An objective has none, which a check in the database keeps. A [won deal](README.md#won-lost-and-renewals) can become a project, and the project shows the deals behind it. A new project or issue takes the customer along from the page of a company.

**A project in Trash takes nothing from its issues.** They stay where they are and show no project. Choosing `No project` for such an issue therefore changes nothing. Changing something else about an issue never writes the two columns, so restoring the project brings its issues back with their milestones, except those that someone put into another one. Meanwhile such an issue has the customer of its deal, or that set on itself, or none. After 30 days the project is deleted for good, and its issues and pages stay.

**Progress is counted, never stored.** The server counts it for the table, the project and agents: the issues that are done, of all that are not canceled or duplicates. A milestone is complete when it has issues and none of them is open. Nothing closes a project by itself. The Issues tab is the list and the board of [issues](README.md#issues) with the project as a filter that nobody can take away.

**The newest update is the health.** An update says On track, At risk or Off track in a few words, with its author and time. An agent signs with its own name, and the update leads to the thread for those who can open it. Nobody changes or deletes an update, the next one corrects it, and the dialog says so before posting. The health is read from the newest update each time and stored nowhere else, so the two cannot differ. Without an update a project says `No update yet` and not that it is fine. **At risk** lists the open projects whose newest update says At risk or Off track, and names who said so and when. Nobody gets news of an update. The tab **Updates** loads all of them, and again only when the project brings a newer one.

**One ID is one update.** The dialog keeps the ID while the words and the health stay, so posting again after a lost answer finds the first one, and the dialog says so. Other words are another update. The database takes an update only from the person or agent who signs the request, and the app may add rows but not change them.

**An objective is a goal that projects serve.** It is a row of `project` whose `kind` never changes, with the same summary, days, home, updates, activity and Trash. Its lead is called owner, `In progress` is called Active, and it has no milestones, links or issues. A project can serve several objectives, and its overview names them. The records are bound to one kind, so the address of a project never opens an objective, and the policies of milestones, links and `objective_project` ask for the kind once more. An objective counts the projects that are completed, of all that are not canceled or in Trash. It lists the canceled ones too. Two of two leaves it active: only a person or an agent closes it.

**Whoever leaves loses the projects they lead and the objectives they own that are not closed,** also in Trash, with a line in the activity. A closed one keeps the name until it opens again. The question before removing someone counts both.

**Agents have five tools for projects and objectives.** `find_projects`, `read_project`, `create_project`, `change_project` and `post_update` are On, and the three that write can be set to [Ask](README.md#questions-and-approvals). `kind` says which of the two a call means. An agent names a project by its ID, and so do `find_issues`, `create_issue` and `change_issue`. `find_projects` filters by customer, and `create_project` and `change_project` set it by the ID of the company. `change_project` changes one thing in a call and does not say what it saw: it reads the project first, and the values of now stand on the card. The card of `post_update` says who will read the update. A card compares projects and milestones by ID when someone allows it, because two projects can have one name. [`move_to_trash` and `restore`](README.md#customers) take projects and objectives too. `read_project` gives a page as its ID and title, like the other tools, and cards and receipts name one only by its ID. So [sharing a thread](README.md#share-after-a-private-run) finds a closed page of a project and leaves no title behind.

## Customers

The founder approved [customers and sales](sales.md) on 28 December 2026. All of its ten steps are built: companies and contacts under **Sales** in the rail, the customer of [projects](README.md#projects) and [issues](README.md#issues), [deals](README.md#deals) with their [follow-ups](README.md#follow-ups), [fields of your own](README.md#fields-of-your-own), the [comments, calls, meetings and emails](README.md#activity-of-sales) on companies and deals, [won and lost deals with their renewals](README.md#won-lost-and-renewals), [import, export and merging](README.md#import-export-and-merging), and [reports](README.md#reports) with [saved views](README.md#saved-views) of deals. Everyone in the workspace and every agent sees and changes all of them.

```mermaid
flowchart LR
  E[Address, once in a workspace] --> K[Contact]
  K -->|works at one or none| C[Company]
  C -->|main contact| K
  C --> D[Domain, once in a workspace]
  E -.->|finds it, except at mail providers| D
  C --> B[Labels of issues]
  C --> L[Links to pages and web addresses]
  P[Project] -->|has as customer| C
  I[Issue] -->|has as customer, if its project and deal have none| C
```

**An address belongs to one contact, and a domain to one company.** The database keeps both unique, also in Trash. The domain is that of the website, without `www.`. Without a website it is that of the first address of a contact there. It is compared as a whole, so `northstar.example` and `maps.northstar.example` are two. Whoever adds a known one gets the first one opened instead of a second. When that one is in Trash, its page offers to restore it. `packages/shared/src/customers/domain.ts` lists the mail providers and the sites with many owners, such as gmail.com and linkedin.com, which never make or match a company.

**A new contact finds its company.** Its address chooses the company of that domain. When there is none, one is made with it in the same transaction, a prospect with the same owner and the domain as its name. Someone can choose another company or none before. A company without a domain takes that of the first address that arrives. A contact who moves to another company is no longer the main one of the old. The main contact is only who someone chose.

**Changes, repeated requests and leaving work as for projects.** Everything that writes a customer takes the workspace alone. A change names the value the person saw, and different properties and addresses never collide. The browser chooses the IDs. `sales_link` holds pages and web addresses, and a page is there only for those who can open it. The page names its companies below its text. Whoever leaves the workspace stops being owner, also in Trash, with a line in the activity, and the question before counts all of them.

**A company takes its contacts and deals to Trash.** `trashed_with_company` marks those that went along, so restoring it brings back exactly these and not one that was there before. A contact can be restored alone. It shows no company until that is restored too. A deal needs its company, so the company has to come back first. After 30 days the hourly job deletes what is left. Its projects and issues stay and do not show it until it is restored.

**The page of a company has five tabs.** Overview has its deals, its projects with health and progress, its first open issues in the order of the list, contacts, links and the activity. Deals and Projects are the tables with only its own, without the name of the company in each row, Contacts lists those who work there, and Issues is the list and the board with the company as a filter that nobody can take away, as in a project.

**Delete now is for a contact who asks for it.** It deletes the row with its addresses and history at once, and has to be confirmed with the name. The history of a company holds the ID of a contact and never the name, so it says “a deleted contact” from then on. Pages, threads and the cards in them keep what somebody wrote. Only people can do this.

**Do not contact is a mark for people and agents.** It stands in the lists and on the page, and no address or number leads to mail or phone. The tools tell agents never to write to such a contact. Nothing stops a connected mail tool.

**Agents have four tools for customers.** `find_customers`, `read_customer`, `create_customer` and `change_customer` are On, and `kind` says company or contact. An address in `words` finds its contact, or the company of its domain. `create_customer` finds or makes the company as the screen does. `read_customer` also gives the projects of a company and the newest 20 of its open issues. `change_customer` changes one thing in a call, as `change_project` does. Cards compare customers by ID when someone allows them.

**Three more tools are for all work.** `create_label` is On. `move_to_trash` and `restore` take a company, contact, deal, issue, project or objective and start on [Ask](README.md#questions-and-approvals). The card names the contacts and deals that go along or come back, and is asked again when they changed since. It says that sub-issues, projects and issues stay, only where there are some. With an ID that is not in Trash, `restore` says what is there.

**The browser loads all companies and contacts** and asks again every 5 seconds, as for projects. It filters and finds words by itself, with the code in `packages/shared/src/customers/filter.ts` that `find_customers` uses too.

## Deals

A deal is something a team may sell to a customer. **Sales** opens on them. It is the third of the ten steps of [customers and sales](sales.md). It is open, [won or lost](README.md#won-lost-and-renewals).

```mermaid
flowchart LR
  D[Deal] -->|always one| C[Company]
  D -->|always one| S[Stage, in the order of the workspace]
  D -->|main contact, others, who sent it| K[Contacts]
  D --> B[Labels of issues]
  D --> L[Links to pages and web addresses]
  D -->|one or none| P[Project]
  W[Workspace] -->|one| M[Currency]
  W --> S
```

**The board has a column for each stage, and the table a row for each deal.** Both have the open deals until someone filters, the same ones, filters, order and sum, and the address of the page keeps them. The sum is of what is visible, and shows once and monthly apart. **Value** orders by the first year, which is once and twelve times monthly. The board shares its columns, dragging and keys with that of issues. A deal has no place of its own in a column, so dragging changes only the stage. A list can be kept as a [saved view](README.md#saved-views).

**Closed** and **Lost because** in the filter find deals by the day they were won or lost and by the reason, also without **State**. A period is a name such as `quarter`, which moves on with the calendar, or two days such as `2026-03-01..2026-03-31`. `period.ts` in `packages/shared` reads it for the address, saved views, [reports](README.md#reports) and agents.

**Amounts are whole hundredths in one currency for the workspace.** None is stored as nothing, never as 0. The list of currencies has only those with hundredths. Changing it converts nothing, which the screen says. Agents read and write whole units with up to two decimals.

**Stages belong to the workspace.** A new one gets Lead, Qualified, Proposal and Negotiation. Owners and admins rename, add, order and delete them in Settings, Sales. A name is there once, and never Won or Lost, which are no stages. Deleting one with deals asks where they go, takes those in Trash along and writes a line in the activity of each other one. One stage always stays. The activity keeps the names that stages had then.

**Changes, repeated requests, Trash and leaving work as for [customers](README.md#customers).** The contacts of a deal can work anywhere. The main one is always among them. A deal belongs to a company, so it goes to Trash and is deleted with it. Its follow-ups stay, as the issues of a project do: they show no deal and get no customer from it until it is restored.

**Agents have five tools for deals and one for the settings.** `find_deals`, `read_deal`, `create_deal` and `change_deal` are On, and `close_deal` starts on Ask. `find_deals` has the filters and orders of the screen and gives the sum. `change_deal` changes several properties in a call, together or not at all. `change_sales_settings` changes stages, [fields](README.md#fields-of-your-own) and the currency. It starts on [Ask](README.md#questions-and-approvals) and works only for someone who may change them.

**The browser loads all deals** and asks again every 5 seconds. It filters, orders and sums by itself, with the code in `packages/shared/src/deals/filter.ts` that `find_deals` uses too. With 3,009 deals the answer had 1.3 MB, 0.1 MB compressed, and took 50 ms. Another layout took up to 0.35 seconds and another filter up to 0.5 seconds on the development server. A team of 20 has far fewer.

### Follow-ups

**A follow-up is an issue with a deal.** It is the fifth of the ten steps of [customers and sales](sales.md). `deal_id` stands on the issue beside its project, and there is no other record of what to do next. So a follow-up is in My issues, can go to an agent and has comments and a history like any other issue.

```mermaid
flowchart LR
  I[Issue] -->|one or none| D[Deal]
  I -->|one or none| P[Project]
  D --> C[Company]
  P --> C
  D -.->|two companies? refused| P
```

**A project and a deal of two customers never share an issue.** Whoever tries reads a sentence with both names, by hand, by dragging, for several issues at once and as an agent. `clashOf` checks it for all of them. When the project or the deal gets another customer afterwards, nothing is refused and no issue changes. Then the project decides.

**The page of a deal lists its follow-ups.** Someone types a title and a day and presses Enter. It belongs to whoever adds it unless they choose someone else. A checkbox finishes one, and day and assignee change in the row. Finished ones are folded away.

**The card and the row of a deal show the open follow-up that is due first.** A late one is red, and a deal without one says **No follow-up**. The filter **Follow-up** finds both, and one can order by it. `followUpsIn` in `packages/shared/src/issues/order.ts` takes them from the list of issues, which the browser has anyway, so the list of deals did not grow.

**Follow-ups in the panel is the list of issues.** It has the open ones with a deal, grouped by due day, and **My follow-ups** has those of whoever looks. Every filter, order, key and the board work there. The open deals without a follow-up stand at its end, each with **Add follow-up**, until someone filters. An issue that is opened there leads back to it.

**Agents plan with the tools for issues.** `find_issues`, `read_issue`, `create_issue` and `change_issue` know the deal. `find_deals` and `read_deal` give the open follow-ups, the first one in front, and `find_deals` filters for deals without one or with a late one.

### Won, lost and renewals

A deal ends as won or lost, and a won one can become a project. It is the eighth of the ten steps of [customers and sales](sales.md).

```mermaid
flowchart LR
  O[Open] -->|day, values, start, end| W[Won]
  O -->|day and reason| L[Lost]
  W & L -->|Reopen| O
  W -->|new, existing or none| P[Project with the same customer]
  O -->|open follow-ups| F[Done, moved to the project, canceled or left]
  W -->|monthly value and an end| R[Renewals, from 60 days before]
  R -->|once| N[New open deal]
```

**Open, won and lost are the state of a deal, and no stages.** The board, the sums, Follow-ups and **No follow-up** have only open ones. Closed ones keep their stage. They are found with the filter **State**, under **Won deals** and **Lost deals** in the panel, on the page of the company and by agents, always as a table.

**Winning is one transaction.** It saves the values, day, start and end, makes or takes the project, settles each open follow-up and makes the company a customer when someone wants that. It takes the workspace alone, so the second of two people finds the deal won and reads who was faster. The dialog also sends what it saw of all that winning overwrites: both amounts, start, end, project and the relationship of the company. If one of them is another now and not what the person chose, nothing is saved. The dialog says what changed, keeps what was typed and follows the deal in the rest. The card of an agent shows old and new, and a change before **Allow** makes it void. Losing overwrites nothing that an open deal has. The ID of the request is that of the line in the activity, so a request that is sent again changes nothing. A follow-up that someone closed or moved meanwhile stays as it is. One that moves to the project is no longer on the deal.

**The project is an ordinary [project](README.md#projects).** `createWithHome` in `modules/projects/projects.service.ts` makes it for both. It has the customer, a lead and a target day, its home begins with the description of the deal, and it gets the pages and links of the deal. An existing project needs the same customer or none, and one without gets it. The deal and the project show each other, and someone can link another project to the deal later.

**Losing asks for one of six reasons, and a note.** The reasons are fixed, so that they can be counted. **Reopen** needs no confirmation. The project, the start and the end stay, and what was done with the follow-ups stays too.

**Renewals lists won deals with a monthly value and an end,** first those that end within 60 days or have ended, then those that end later. **Start renewal** makes one open deal with the customer, contacts, owner, values and project, and the source Existing customer. `renews_id` is unique, so a second click opens the same one. The old deal stays on the list until the new one is won or lost, and a renewal in Trash no longer counts. **Will not be renewed** takes a deal off the list. `renewal.ts` in `packages/shared` has these rules for the screen and for agents.

**Who follows a deal hears that it is won or lost.** The lead of a new project follows the deal from then on, and hears that they lead the project. Reopening is no news.

**What reports need is kept.** The lines `won` and `lost` in the activity have the day, the values of that day and the reason, and later corrections of the deal leave them. The deal has its state, day, reason, source and the day it was added.

**Agents close deals with `close_deal`.** It takes what the dialogs take. Its card names the values, the project with lead and home page, and what happens to each follow-up. When something it relies on changed since, it asks again. `find_deals` filters by state and by renewal, `create_deal` with `renews` starts a renewal, and `change_deal` changes the start, the end, the project and whether it will be renewed.

### Reports

**Reports** in Sales says what was won and lost in a period and what is open now, for everyone or one owner. It is the last of the ten steps of [customers and sales](sales.md).

```mermaid
flowchart LR
  D[All deals not in Trash] --> F[salesReport in packages/shared]
  P[Period and owner] --> F
  F --> S[Screen, in the browser]
  F --> T[read_sales_report, for agents]
  S -->|each number| L[List of its deals]
  S -->|Export| C[CSV file]
```

**One function counts.** The browser has all deals already, so the screen needs no request of its own, and `read_sales_report` counts the same way in the API. Both are tested with forty deals whose numbers were counted by hand.

| Number                        | What it means                                                                                                                                                                                 |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Which deals count             | By the day they were won or lost, both ends of the period included, with the values they have now. Not those in Trash or reopened                                                             |
| Won once                      | What the won deals bring once, together and for each month until today                                                                                                                        |
| Won monthly                   | New money each month. A renewal counts only with what it adds to the old deal, never below 0. If the old deal is in Trash or deleted, it counts in full                                       |
| Deals won                     | Won of all that were won or lost, in whole percent. A dash when none was                                                                                                                      |
| Days to win                   | The median from the day a deal was added to the day it was won. One that was added after it was won does not count here. A dash when there is none                                            |
| Open deals, by expected month | Those open now, whatever the period, by the month of their closing day. Months that have passed are one row, **Before this month**, and those without a day another. Bars show the first year |
| Where won deals came from     | For each source how many were won, and of how many that were won or lost                                                                                                                      |
| Why we lost                   | Lost deals by reason                                                                                                                                                                          |

**Period and owner stand in the address.** The usual period is the last 12 months, which end with this one. **Other days…** takes any two. An owner who has left can be chosen while closed deals keep the name. A period of more than a year begins its months with the first won deal.

**Each number leads to its deals,** with the period and the owner in the filter. **Won monthly** and **Days to win** lead to all won deals. No filter can tell which of them bring new money each month, so the screen says how many do. The months have a chart, and a table for screen readers that also shows up for whoever gets there by keyboard.

**Agents read the same with `read_sales_report`.** It is On, takes the period and an owner by name, and returns every number of the screen, and the names of the deals when at most ten were won or lost. `find_deals` finds the others with `closed` and `lostReason`.

**Export writes what is on the screen.** The browser makes a CSV file with one row for each number or bar, for the period and the owner that are chosen. Its name has both. Amounts are numbers, and the header says the currency. Open months have the number of their deals too.

## Fields of your own

A team decides what else it wants to know about a company, a contact or a deal, such as the type of work or the hours. It is the fourth of the ten steps of [customers and sales](sales.md).

```mermaid
flowchart LR
  F[Field of deals, companies or contacts] -->|text, number, date or choice, for good| T[Type]
  F -->|only a choice, in an order| O[Choices]
  V[Value] --> F
  V -->|one of the choices| O
  V -->|one each| R[Deal, company or contact]
```

**A value is stored by its type.** `sales_field_value` has a column for each of the four, and the database lets a value use only that of its field, and belong to only one record of the right kind. So 9 stands before 10, days stand as days and choices as in Settings. What has no value comes last. A record has at most one value for a field.

**Owners and admins manage fields in Settings, Sales.** They add, rename, order and delete fields and the choices of one. The type stays. A name is there once for each kind of record, whatever the case. Nobody has to fill in a field. Deleting a field or a choice says first how many records use it, and how many in Trash. It takes the value from all of them and writes a line in the activity of each that is not in Trash. Saved views [lose it too](README.md#saved-views). The activity keeps the names that a field and a choice had then.

**Everyone fills them in on the page.** They stand last in the properties, and a change works as for every other property: it names the value the person saw, and is refused when someone else was faster.

**A table shows three fields.** They are the first three as in Settings, and the one that orders the table comes before them. A wide table gives each a column. In a narrower one, also on a phone, they stand below the name, with the name of the field. All others are on the page of the record. So an admin decides with the order in Settings what everyone sees, and a table stays readable with twenty fields. In the table of deals a value can be changed in its cell. A card on the board shows only the field that orders the board.

**The filter and the order have all of them.** A choice is filtered by choices, a text by words, and a number or a day by from and to, both included. Each can also be filtered by having no value. The words in the search of companies and contacts find them too. The address of the page keeps all of this.

**Agents use the names.** `read_deal`, `find_deals`, `read_customer` and `find_customers` give the values and say which fields there are. The last one of each pair filters and orders by them. `create_deal`, `change_deal`, `create_customer` and `change_customer` set and clear them. A name, a choice or a type that does not fit changes nothing, and the answer lists what exists. `change_sales_settings` manages the fields.

**The browser loads all fields** and asks again every 5 seconds. The code in `packages/shared/src/sales-fields/filter.ts` filters and orders for the browser and the tools.

## Activity of Sales

People write what was said on the deal or the company it is about. An agent named there works on it. These are the sixth and seventh of the ten steps of [customers and sales](sales.md).

```mermaid
flowchart LR
  T[Comment with replies] --> A[Activity of a deal or a company]
  L[Call, meeting or email with day and contacts] --> A
  A -->|that of its deals| O[Page of the company]
  U[Updates of its projects] --> O
  L -->|the newest day| Z[Last contact]
  T -->|followers and who is named| N[News in the inbox]
  L -->|only who is named| N
  T & L -->|an agent who is named| W[Its thread for this deal or company]
  W -->|log_activity| T
```

**Comments are those of issues.** The box, the replies, `@` for teammates and agents and the rule that only the author changes or deletes one are the same code, with `comments/api/mutations.ts` saying where it is saved. They have a table of their own, `sales_activity`, because the key of a comment of an issue contains the issue.

**A call, a meeting or an email has a day, contacts and a short text.** The day cannot be one to come, counted in the time zone of the workspace. The activity shows the newest first, and these stand at their day, so one that is logged late does not look new. What someone wrote belongs to a deal or to a company, never to both, and goes to Trash and is deleted with it. A contact who is deleted for good leaves the entry without the name.

**Last contact is worked out, not stored.** It is the day of the newest call, meeting or email that is neither deleted nor in Trash. A company counts those of its deals, a contact those it took part in. The tables of companies and contacts show it and can be ordered by it.

**An email is there once.** `messageId` is the header Message-ID, which is the same in every mailbox. It is unique in a workspace, and whoever writes activity takes the workspace alone. So the second of two agents gets the first entry, also at the same moment. Agents read mail with the tools they are connected to, and only when asked. Runhall has no mailbox and no schedule for it.

**News follow the rules of [issues](README.md#issues).** Whoever creates, owns, comments on or is named on a deal or a company follows it, until they choose **Following**. Followers hear of comments and of a deal that is [won or lost](README.md#won-lost-and-renewals). A mention and becoming the owner always reach the person, and nobody hears of what they did themselves. Calls, meetings and emails are news only for those they name. `news` of the deal or company counts up, and `sales_follower.seen` holds what each person has seen.

**Agents write with one tool.** `log_activity` is On and writes a comment, call, meeting or email. `read_deal` and `read_customer` return the newest 30 lines of the activity and say how to read older ones. An agent does not change or delete what it wrote, as on issues.

**An agent works on a deal or a company as on an [issue](README.md#an-agent-works-on-an-issue).** When a person names it in something new, also in a call, a meeting or an email, it gets the whole text once. `agent-work.ts` has the part that both share: finding the threads, locking them, and starting or continuing one. `conversation.deal_id` and `company_id` name what a thread is about, with one thread for each of them and agent, and with a private agent one for each person. The page lists the threads below its properties for those who can open them, and the bar of the thread leads back. The thread is told to read the deal or the company first and to answer each message with one comment there, which is mostly a reply. `flag_result` does nothing there, and in Trash the thread is like any other. Changing a text starts nothing, and neither does what an agent writes. There is no agent as a property, because a deal has an owner and its work is in its issues.

**A link is `<company:ID>`, `<contact:ID>` or `<deal:ID>`.** It shows the name as it is now, wherever [`<issue:12>`](README.md#issues) does, and pasting the address of such a page makes one. One in Trash or gone says so. Agents are told to write these too.

## Import, export and merging

```mermaid
flowchart LR
  F[CSV file] --> R[Rows and columns]
  R -->|plan| V[Preview, writes nothing]
  R -->|same plan, workspace alone| S[Companies, contacts, deals]
  S --> N[(sales_import_record)]
  N -->|undo within 30 days| S
  S -->|rows on the screen| E[CSV file]
  E --> F
```

**The preview and the import are one plan.** `modules/sales-import/sales-import.rules.ts` works out from the file, the columns and what is there which rows are new, known or left out, and why. The preview shows that plan. The import works it out again with the workspace to itself, so a contact that somebody added meanwhile is a known one. The card of an agent is asked again when its numbers are no longer right. The browser chooses the ID of the import, so a repeated request finds it done. A row whose stage is none of ours is left out until someone chooses one for it, also when its deal is known. `modules/sales-import/columns.rules.ts` guesses where a column goes from its name, in English and German and as HubSpot and Pipedrive write them.

**Known ones get only what they lack.** A contact is known by any of its addresses, a company by its domain or else its name, and a deal by its name and company. So the same file twice changes nothing. Nobody gets news, and the activity of each record has one line that says it was imported.

**Undo brings back what was there.** `sales_import_record` holds each record that came or got something, with what it got. What nobody changed or used since goes, or loses what it got. The rest stays, and the page of the import lists it. A field that the import made goes only when nobody changed it, its place or its choices since, and nothing has a value in it, also not in Trash. The confirmation and the card of an agent name the fields that go and those that stay. After 30 days no import can be undone, and the hourly job deletes it with these notes. What it brought stays.

**The browser writes the export** from the rows it shows, with the filter, the order and all own fields. The import reads it again. A cell that a spreadsheet would run as a formula gets a tab before it.

**Merging moves everything to the one that stays.** `merge_companies` and `merge_contacts` in the database move contacts, deals, projects, issues, addresses, labels, own fields, links, activity, followers and threads in one transaction. A [saved view](README.md#saved-views) that filters by the other company then has the one that stays. Where both have a value and differ, someone chooses. `former_customer` keeps the ID and the domain of the other one. So old links lead to the one that stays, and its domain finds it. It cannot be undone.

**Agents have two tools for this.** `import_customers` and `merge_customers` start on [Ask](README.md#questions-and-approvals). `import_customers` takes a file of the thread and looks before it imports, which needs no card. The card has the numbers, the columns, each new field and what is left out. An import with a new field also follows the rule of `change_sales_settings`, and the stricter of the two counts. The tool undoes an import too. Downloading an export stays with people.

## Search

People search in the menu, and agents with `search_pages`, `find_issues`, `find_projects` and `find_threads`. `search_pages` also finds companies, contacts, deals and routines. All of them use one ranking, and row-level security decides what it sees. It covers parts 1 and 2 of [MEM-10](../requirements/company-brain.md#mem-10-search-precisely-or-by-meaning). Only `find_issues` has filters.

```mermaid
flowchart LR
  Save[Page, issue, project, company, contact, deal, routine, comment, call, message or name of a thread is saved] -- trigger, same transaction --> Passage[(passage)]
  Worker -- meaning of new passages --> Passage
  Worker -- words that are there --> Word[(word)]
  Query --> Words[Words, beginnings, similar words]
  Query -- the same model --> Meaning
  Passage --> Words
  Word --> Words
  Passage --> Meaning
  Words -- half --> Fit[Best passage of each page, issue, project, thread, company, contact, deal or routine]
  Meaning -- half --> Fit
```

**A passage is what is searched.** Triggers cut each page, issue, comment and message into passages of at most 900 characters, at the end of a line or a sentence, and give each the title. A passage of a comment has no title, because the words of the title belong to the issue and would count for every comment. This happens in the transaction that saves, so words are found at once, and an old text never is. Passages that did not change stay. A page, an issue or a thread takes the place of its best passage, and the menu and the agent see that passage. So an issue comes once, also when only a comment fits. The words of a comment show the names of people as they are now. A search does not find a comment by a name after `@`, because the comment keeps an ID there. A deleted comment loses its passages with its words. An issue in Trash keeps them, and no search looks at them. A project or an objective has one passage, its name and its summary. Its home is a page and is found as one.

**Companies, contacts and deals are found by what they say and by what was written about them.** A company has a passage with its name, its domain and its line, a contact with its role, addresses, phone and link, and a deal with its description. That of a contact and a deal has the name of the company in its title, so the name of a customer brings its people and deals too. A new name changes them in the same transaction. A comment, call, meeting or email has passages that belong to its deal or company. So a deal is found by a reason that stands only in a call. Short texts mean a little of everything, so what reaches less than 40% of the best of the three kinds is left out of all three. Everyone in the workspace finds them, because everyone sees Sales. `find_deals` and `find_customers` keep their filter by words, which is the one on the screen, so their counts and sums stay exact.

**A routine is found by its name and its instruction**, by whoever sees it, and by an agent as far as its reader does. The result says whose it is and opens its page. One in Trash is not found. `find_routines` stays the list of one agent.

**`FOR-12` is looked up and not ranked.** With the prefix of now or as `#12`, in any case, that issue comes before everything else. `12` alone is a word like others, so an amount or a year never puts an issue first.

**The worker adds the meaning.** A passage without a `meaning` waits for it, which is all the queue there is. So nothing is lost with a worker, and older text gets its meaning after an update. One worker does it at a time, about 45 long passages a second. Until then the passage is found by its words, and one that the model cannot read stays like that. A changed passage has a new ID, so the meaning of an old text cannot land on it.

**The model runs in the API and in each worker, on the processor.** It is [bekko-embedding-v1-a25m](https://huggingface.co/hotchpotch/bekko-embedding-v1-a25m) under the MIT licence, with 384 numbers for each text, and knows English, German and many other languages. No text leaves the server. `pnpm run stack` fetches it once for a machine, 234 MB, at a pinned revision and with checked SHA-256. `SEARCH_MODEL` names its folder. It has a thread of its own, so nothing else in the process waits for it. It takes 500 to 600 MB of memory in each process and 4 to 9 ms for a query.

**Words count half and meaning counts half.** For the words, each one of the query has a weight as in BM25, where a rare word says more. A passage gets the share of the weights that it has. The title counts twice. The last word may be a beginning, unless it is a number. A word that nobody wrote stands for up to five similar ones, so typos are found. Common words count only when there are no others. The meaning is the cosine of the two vectors, from 0 at 0.25 to 1 at 0.6. A passage in which the whole query stands as written, such as a name, a date or an amount, gets 0.25 on top. What reaches less than 0.1, or less than 40% of the best, is left out. When the model cannot read a query, such as a code or random letters, a passage has to have one of the words.

**"Quoted words" have to stand together as written, `or` offers a choice and `-word` leaves out.** Otherwise not every word has to be there.

**The index says where, the policy says whether.** Behind row-level security PostgreSQL does not use a text index. `passages_with` returns the places of the words among the pages, the threads, the issues, the projects, the companies, the contacts, the deals or the routines of this workspace past the policies, and how often, but no text. The words of each kind have an index of their own, so a search for pages does not weigh the words of comments. The query joins them to the passages that the reader can see. How rare a word is counts only among those too. `words_like` can find a similar word on a page that the reader cannot open. It then finds nothing, and says nothing about the page.

**It reads every vector of the kind that it looks for.** That is exact and needs no index for vectors. The menu looks for pages, threads, issues, projects, objectives and Sales at the same time. Among 5,000 pages, threads and issues each, with a comment on every issue and 25,000 passages, that takes 69 ms, and 83 ms at the 95th percentile, on a Mac with two processors for the database. With one processor it takes 170 and 229 ms. Another 1,000 companies, each with a contact, a deal and five calls, add 35 to 55 ms, measured on a busier Mac. The time grows with everything that is written. Only for the results that are shown does the database look up the rest, such as the status of a thread.

**Two tests hold the quality.** [One](../../apps/api/test/search-quality.db.test.ts) asks 165 queries of six kinds about 20 pages among 288 others and 60 comments, and fails when too few find the right page first or among the first five, or when a code is not found. [The other](../../apps/api/test/search-speed.db.test.ts) needs an answer within 300 ms at the 95th percentile. The first weights were picked with 86 of the queries. The other 79 came later, so they say more about how good the search is for others. The [meeting notes](../meetings/2026-12-27/search.md) have the measurements and what was left out.

## Model connections

The founder approved this on 25 December 2026 as the first part of [Ask](ask.md), which came before agents. The workspace owner connects model endpoints with their own keys and picks the default model.

**A connection comes first, then its models.** A connection is a name, an endpoint and an API key. The endpoint is asked for its models before the connection is saved, which finds a wrong address and often a wrong key. The owner then chooses from that list, without the models that cannot use tools or write text. An endpoint without a list works too, because any name can be typed.

**A stored model has passed its test.** Before a model is added, it has to stream, call a tool and use the result. Another address or key repeats this for every model of the connection. If one fails, nothing changes and the owner sees why. No transaction stays open during a test. Before writing, the caller’s role is checked again, and so is the connection that was tested.

**Only the workspace owner manages connections.** An endpoint receives restricted pages that admins cannot read. The API checks the action, and row-level security shows the rows to the owner alone. After a transfer, the new owner manages them and the old one no longer can.

**A key opens for one address only.** It is encrypted with a key derived from `ENCRYPTION_KEY` and bound to its workspace, connection and address. A changed address therefore needs the key again, even if someone edits the row. The browser only learns that a key exists.

**Requests go to public HTTPS addresses.** The check applies to the address the server really connects to, and redirects are refused. An operator can allow exact private origins with `PRIVATE_MODEL_ORIGINS`, such as a local Ollama. Every workspace owner on the installation can then use them.

**Failures come in our own words.** An endpoint’s reply can repeat the key, so the owner sees a reason and the HTTP status, and the reply is dropped.

**Each thread keeps its own model.** The owner’s default is where a new agent starts, and an agent has a model of its own. A new thread starts on the model of its agent, and anyone who writes can pick another one of any connection. Members see connection names and model names, never an address or a key. The thread stores its model, so a new default leaves existing threads where they are. Help with writing on pages always uses the default.

**A removed model is never replaced silently.** Removing a model or its connection clears it from every thread that used it. The thread then says so, a run that needs it pauses for that reason, and the next follow-up or Continue has to name a newly picked model. The workspace lock keeps a removal and a question from passing each other.

## Questions on a worker

A member writes to an agent, and a separate worker answers. This began as the second part of [Ask](ask.md). [Agent runs](agent-runs.md) explains the design and what comes later.

**Our tables are the record.** `conversation` names who asked and which [agent](README.md#private-agents), and there is no thread without one. A run names the version of the agent it works with. `run` holds the status, the claim and the reply being written. `event` holds the question and every finished step in order, and is never edited. The question, its run and its job are saved in one transaction. The browser chooses the conversation’s ID, so sending the same question again asks once.

**pg-boss only decides which worker tries.** A job holds the workspace, the person and the run, never what was asked. If a worker dies, another one gets the job after 10 to 15 seconds and continues after the last finished step.

**A claim decides who may write.** The claim is the number of the queue’s attempt, and only a later attempt can take a run. Every write names that number and needs a run that is still going. A worker that was frozen, replaced or stopped therefore changes nothing.

**Only the person who asked can read a thread with a private agent.** Row-level security shows it to nobody else, including the workspace owner. It belongs to the membership and is deleted with it. Threads with [public agents](README.md#public-agents) can be shared.

**Each tool call checks access again.** `search_pages` and `read_page` call the same page services as the website, as the person who asked or as the public agent. No transaction stays open while the model works.

**The browser follows a stream.** The API looks for news every 300 milliseconds and checks membership each time. All queries of one look see the same moment of the database, so a step never shows both saved and as a draft. It also checks the session before it sends anything. After a lost connection, the browser continues from the last event it saw.

**A run that cannot continue pauses and says why.** The reasons are no model, or one that was removed, a model that did not finish its answer, a conversation too long for the model, a used-up budget of its provider or of the person it counts for, a repeated tool call, 500 steps, or a step that lost its worker more than five times. [Long questions](README.md#long-questions) explains the limits.

The crash test runs 50 questions of 40 steps each while killing workers at random. Run it with `pnpm run test:crashes`.

## Long questions

This began as the third part of [Ask](ask.md). A question can take hundreds of steps. The person can steer it, the model keeps an overview, and nothing runs or costs without end.

**A message joins the next step.** The person can write while the agent works. The message is saved as an event, the step in progress finishes, and the next one reads it. A message that arrives while the model finishes its answer keeps the run going.

**A summary replaces older steps for the model only.** Before a request would fill 85% of the model’s window, the model sums up the older steps. Everything the person said stays word for word, and so do the newest steps. The model can read an earlier step again with `read_step`. The screen shows every original step and where each summary took over. A finished step opens to show what the model got from it at the time. The window comes from the endpoint’s list of models. If it gives none, a summary is made when the endpoint says that a request is too long.

**A failed request is tried again.** Waits grow from 2 seconds to a minute, or last as long as the endpoint asks, up to 5 minutes. After five failures the run pauses. A model that sends nothing for 2 minutes counts as failed, or 5 minutes at a private address. If a failed reply still reports its charge, the budget counts it. A wrong key or address pauses at once.

**A loop ends.** After the same tool call three times in a row, the model is told that the result will not change. After 20 the run pauses. Step 500 answers without tools and then the run pauses too.

**The owner can set a monthly budget for each provider.** A provider is one connection under Models, and it is what the bill comes from. Its budget covers all work with its models in a calendar month, in UTC, and starts again on the first. Without a budget nothing limits it, and its card says so. Once it is used up, only work with this provider pauses, and the reason names it. The budget is checked in one place, `openModel`, before each request, so requests already on their way can go slightly over it. Testing a connection or a model stays outside: it works without room in the budget and is not counted. A new name or key keeps the budget and what was used. Removing the connection and adding it again starts at zero.

**A budget is in dollars if every model of the provider reports what it charges, and in tokens otherwise.** No price list is used. If the owner later adds a model that reports no charge, a budget in dollars stays, and its card names the models it leaves out. Setting it again is then in tokens. Once the dollars are used up, these models pause too.

**The owner and admins can give each person a budget for a week.** They set it under Teammates, also for themselves and each other. It covers everything that counts for the person, with all agents and providers together, and starts again every Monday at 00:00 UTC. Nothing is carried over. Without one nothing limits the person. Work needs room in both budgets. Once the person’s is used up, everything that counts for them pauses, and the reason names the person and whom to ask. Ask AI says the same, and suggestions while writing stop. Others go on with the same agent. A paused run still counts for the person whose words began it, whoever continues it.

**Whoever sets a person’s budget chooses dollars or tokens,** because the person can use several providers. Dollars count only reported charges, so the dialog names the models they leave out. Tokens count every model. Once either is used up, all models pause.

**The budget of a person is checked first.** `openModel` looks at it with the view of the owner, also when a public agent works as itself, and then at the provider’s. With both used up the thread names the person, because another model would not help. A thread keeps the reason it paused for. If the person’s budget is what stops it now, or no longer does, Continue lets it go on once. The worker then pauses it again for the current reason without asking a model, and that decides whether it can take another one.

**A person’s budget is a row of its own, `person_budget`, and ends with the membership.** Every member can read `membership`, and a policy hides rows but no columns. Only the person, the owner and admins can read the row, and only the owner and admins can change it. An invitation has no budget until someone joins. Whoever leaves and comes back has none until it is set again. A new one counts what they used earlier in the same week. Work that goes on for someone who left has no limit but the provider’s.

**A paused thread can take another model.** This is possible while it is paused because its model was removed, failed or found the conversation too long, or because the budget of its provider is used up, not for the budget of a person. Whoever continues picks the model in the message box, and the thread keeps the new one. A thread at work, a finished one and one that paused for another reason keep their model. The new model gets the conversation as it stands, with its summaries and without the reasoning of the old one, which only its own provider can read. If that is too long for it, it sums up the older steps first. It gets pictures only if it can read them.

**Usage is saved by day, person, agent, provider and model.** `model_usage` has one row for each, with the reported cost, tokens in, tokens out, and the tokens of requests without a reported charge. The person is the one whose words began the work, also with a public agent, in its tasks and when it looks back. Help with writing counts for the writer and has no agent. A request adds to its row once, in the transaction that saves its step. The owner and admins can read all rows, everyone else their own, and a public agent those of its own work. Rows stay when an agent, a person or a provider goes. The person and the agent keep their names as `actor`, and the row keeps the name of the provider and the model.

**Spending and Your usage show the same report.** The owner and admins open **Spending** in Settings, and everyone finds **Your usage** behind their picture, there under **Company**. The other tab is about [your own plans](README.md#what-your-own-plans-did). The report has cost and tokens of a month, the last 12 months as bars, and the month by agent, provider and model. Spending adds people and roles, and one filter narrows it down to a person or a role. `spending` asks for the action `spending.read`. `ownUsage` takes no person and answers about the caller alone, also for the owner. Months are calendar months in UTC, and one in which nothing was used stays in the list.

**Budgets there are for now, whatever month someone looks at.** A month of usage and what is left of a week are never one number. The table of people has a column of its own for this week, and the budgets of providers have a table of their own for the current month. The dialog from Teammates sets a person’s budget there too.

**A role counts everyone who has it today.** Someone with several roles counts in each, so the roles can add up to more than the total, and the page says so. People without a role, also those who left, stand under **No role**. Someone who left, a deleted agent and a removed provider keep their names in the report. Tokens without a reported price stand beside the cost. Where nothing else was used, no cost is shown instead of $0.

**Continue goes on from the last finished step.** Every pause says why and keeps the work. Continue can carry a message, and it starts the counts of steps and repeated calls again.

**A finished question shows what it used.** The amount says “at least” when a request ended without a report, for example because its worker died.

## Conversations

This began as the last part of [Ask](ask.md). A person can follow up on an answer, find what they asked before and start again.

**One box takes everything a person says.** The server decides what it is. It adds the text to a question that is under way, continues a paused one, or asks a follow-up when the last question has ended. Nothing typed is lost because an answer finished a moment earlier. The browser gives each text an ID, so sending it again after a lost connection says it once.

**A follow-up is a new run in the same conversation.** The model gets everything before it, with summaries where they took over. Reasoning and its signatures stay only within the run, the endpoint and the model that wrote them. Earlier answers are sent as their text and tool calls, so another model or endpoint can carry on. Steps, repeated calls and lost workers are counted for each question on its own. One question runs at a time. A new conversation gets nothing from another.

**Earlier threads stand beside their agent.** Each has the name of its first question. The latest activity comes first, 20 at a time, with a mark on those that are still working or paused. The order comes from the last event of each conversation, or from the end of a snooze.

**Thirty questions measure the answers.** An [invented company](../../apps/api/test/questions.ts) of 20 pages answers 20 of them and says nothing about 10. They go to a private agent whose only instruction is “Answer from our pages.” A person reads the report. On 25 December 2026 one real model answered all 20 with the right page linked, and said for all 10 that the pages do not contain it. With word search alone it took 192 steps on DeepSeek V4.1 Flash. With [search by meaning](README.md#search) it takes 118 to 137, and the answers stay right. In one of seven runs, one answer also linked a page that does not exist. To run it, set `QUESTIONS_ADDRESS`, `QUESTIONS_MODEL`, `QUESTIONS_KEY_FILE` and `QUESTIONS_REPORT` and run `pnpm run test:db thirty-questions.db`. It costs about two cents.

## Private agents

This is the second step of the [plan for agents](agents.md). A member makes an agent with a name, a face, instructions and a default model, talks to it and shares it with teammates.

**An actor is a person or an agent.** `actor` has one row for each member and each agent of a workspace. Pages, revisions and events name an actor instead of a user. An actor outlives its membership or its agent, so work keeps its author. The name of a person is read from their account, and the name and face of an agent are kept on its actor. The migration gave every existing author an actor, also those who had left.

**A private agent has no access of its own.** Its run works in the scope of the person who wrote to it, with the checks of everything else that person does. Two people who use one agent can get different answers from the same instructions, and neither sees the threads of the other.

**Instructions and the default model make a version.** Versions are only added. The maker always uses the newest one. `agent_share` holds the version of each teammate until they choose **Update**. **What changed** shows them their version beside the newest one first. A run records its version when it begins and keeps it over a lost worker, a pause and Continue. The next run takes the newest version its person has. A new thread takes its model from the same version, or answers `changed_elsewhere` when that moved. A name or face is not part of a version and changes for everyone at once.

**Saving names what the person saw.** If the version, the name or the face changed since, the answer is `changed_elsewhere` and the text stays on the screen. Saving or restoring what the agent already says adds nothing, so a request can be repeated.

**The maker and admins can edit it. Using it is separate.** The owner and admins can change, share or delete an agent that they cannot use, and nobody can share one with themselves. The policies on `agent`, `agent_version`, `agent_share` and `conversation` enforce both rules.

**Stop sharing ends the work first.** One transaction locks the workspace, ends what the agent does for that teammate, also what is paused, and removes their share. Reading an agent holds the shared lock, so it is there or not found. Their threads stay stored but nobody can read them until the agent is shared again. Removing a member deletes theirs. Deleting an agent deletes its threads, runs, versions and shares, and leaves its actor. A worker that saves a step locks the workspace before the run, in the same order, so a removal and a working run never wait for each other.

**An agent without a model says so.** Removing a model clears it from every version. A new thread then has to name one, because another price or quality should never come unnoticed.

## Public agents

This is the third step of the [plan for agents](agents.md). A public agent belongs to the workspace. It reads pages with its own roles, people use it together, and it is the kind a new agent gets unless its maker chooses private.

**A public agent reads as itself.** `agent_role` gives an agent roles to read with and roles that may edit it. A transaction is scoped to a person or to a public agent, never both: `inScope` sets `app.agent_id` for a run of a public agent, and the policies on pages then ask for the agent’s roles instead of a person’s. Its model requests hold only what those roles open, whoever asked. Without a role it reads the pages that are open to everyone. Membership and admin rights never count for an agent.

**Its reading roles decide who can use it.** A person uses it when they hold every role it reads with, so its answers reach nobody who could not have read the pages. The owner and people in a role that reads every page can use each one. An agent without reading roles is for everyone. To anyone else it looks the same as an agent that does not exist, in lists, by its address and in its threads.

**A role can read every page.** `read_role.unrestricted` marks it, for people and agents alike. It reads what the owner reads, and the role screen says so in plain words.

**Admins and its editor roles edit it, not its maker.** The form says this before saving, warns a member who would lose the agent and offers **Let Finance edit it**. Nobody can save roles that leave them neither able to use nor to edit the agent. Saving names the roles the person saw. If another editor saved in between, the answer is `changed_elsewhere`, the choices stay on screen beside what is saved now, and **Save over it** is a second decision. Creating an agent again under the same ID with other roles or another kind is `already_created`. Whoever may edit can give it any role, also one they do not hold, and the form says what the agent will then read and who can ask it. Opening an agent to everyone asks first. Roles are not part of a version and apply at once. A role that an agent reads with or is edited by cannot be deleted. The answer is `role_held` and names the agents, and the list of roles says under each role which agents read with it and which agents its people can edit.

**A thread is Shared or Only me from its first message.** `conversation.private_to` names the one person of an Only me thread and is empty for a shared one. A shared thread is open to everyone who can use the agent. An Only me thread is open to its person alone, also in the list, the stream and the model request of anyone else, and the owner cannot open it either. The agent has the same access in both. A run in an Only me thread is scoped to the agent and that person. There it sees its own threads with that person and those it opened itself with another public agent it can use, which is how it will hand over work that stays with the same person. It sees no other Only me thread of that person, and none of anyone else. Threads of private agents are always Only me.

**Several people write in one shared thread.** Every message carries the actor who wrote it, and the model request puts their name before it. What arrives while the agent works joins the same run, in the order of the event log, which is the order everyone sees. Choosing a teammate after `@` makes a note. A pasted full name opens the same list. The composer says who was picked before the message is sent, and sends the ID. The server never reads names in the text. The server checks that the person can use the agent before saving anything and otherwise returns `not_a_reader` with their name. A note starts no run, and the model reads it in its next step, also during a run that is under way. Whoever chooses **Continue** is stored with it: the model reads “Mira Klein: Continue.”, and the screen says “You continued.” to that person and the name to everyone else. **Continue** stays with the run that is paused, whatever notes follow. A thread can open with a note: it then has a run that is complete from the start, with no question, no job, no model request and no look at the budget, and the first real message starts the first work and asks for the budget.

**A run belongs to the agent, not to who started it.** It goes on when that person loses the role or leaves the workspace. A shared thread stays with the name of its starter, and others follow up. An Only me thread of someone who leaves is deleted with them, and one of someone who lost the role stays stored and hidden until they have the role again. Every search of a run reads the roles at that moment, so a page is gone from the next search once the agent loses the role that opened it. An open stream ends with `not found` when its reader loses the role, also while nothing runs.

**An open thread is followed while it is quiet.** Its stream stays open as long as someone can see the window, so a message of a teammate and an agent that comes back by itself appear without a reload, also in an Only me thread. A quiet look reads only the last position and the status of the thread, every two seconds, and the history again only when one of them moved. Each look checks access, and the sender checks the session after each look, so the stream ends within seconds of a sign-out, also while a model says nothing. The screen stops following a thread that answers `not_found` and retries any error that can pass.

**A window that nobody sees follows nothing.** A browser opens only six connections to one address for all its windows together, so hidden ones would keep the others waiting. `useIsSeen` in `hooks/use-is-seen.ts` is the one place for this, and queries that repeat pause by the same rule. The stream of a thread closes and begins again with the whole thread. The picture of a computer that someone only watches stops too. Whoever has control keeps it, because they may look for a code in another window. Only the inbox goes on asking in a hidden window, with a short request every five seconds, because the notifications come from it.

**Copy as public agent** opens the form for a new public agent with the name, face, instructions and model of a private one. Everyone who can use the private agent finds it in the `…` menu of its chat and copies the version they have. The person chooses its roles. The private agent and its threads stay as they are.

## Agents work together

A person can pick a name after `@` at the start of a message. The composer sends the kind and ID. A person gets a note in a Shared thread. Choosing an agent asks this agent to hand the work over. Both the sender and the agent must be able to use it. The model can also use `list_agents` and `delegate` on its own or hand independent parts to copies of itself.

**A task is a thread.** Its first event holds the task, who asked, for whom and the calling thread. It carries no earlier conversation. It inherits the same person for Only me. The agent that opened it signs the request even when it reads as a person. The receiving agent works with its own access, version and model. Only in a thread on a person’s own computer does it [take over the model](README.md#hand-offs-on-a-device) of the caller. The link in `task` remembers the calling run and the step where the row belongs. Task threads stay out of the sidebar. The row opens the same chat in a sheet, with its own stream, composer and controls.

**One answer per group.** The worker [settles calls and delivers results](agent-runs.md#handing-over-work). It records the position of a finished answer, so later messages cannot replace it. The caller reads that event with its current access. If the role is gone it gets a notice instead. A deleted agent leaves its name and a stopped task. The `tasks` tool can list, stop or read more of a result in this thread, and answer what a task asks. The reports share 16,000 characters, giving shorter results their space first.

**Stop follows open tasks.** Under the workspace lock the server stops the latest run, marks all open children reported and visits their threads in each reader’s scope. Starting more tasks and delivering reports take the same lock. Stopping one row leaves that row unreported so the caller hears about it. Losing a private share or deleting an agent stops its open work before access disappears. Removing a member deletes that person’s Only me threads together. Shared work goes on.

### Threads are found and written to

An agent has `find_threads`, `read_thread`, `message_thread` and `start_thread`. People have the same search in the menu, under the pages. The two that read can be switched off, and the two that write can also [ask first](README.md#questions-and-approvals).

**The search looks in what people and agents wrote.** Each event stores its `words` when it is saved, so a message, a note, an answer, what someone answered on a card and the title of a task are found. The title that someone gave a thread is searched too. What a tool was asked or answered is left out. Otherwise a search would find every page an agent ever read, and what it noted about a person. So clearing a note has nothing to change here. A skill started with `/` is found by its name, but not by its text. The first 100,000 characters of each message are searched. A task is marked as one. With words the best match comes first, otherwise the newest activity. [Search](README.md#search) describes the order.

**A thread is found by its best message.** Whose turn it is and whether a thread is active, snoozed or settled comes from the same SQL as in the [lists](README.md#owners-snooze-and-settle). The next 20 go on after the last one by its activity. With words, `next` says how many came before, because each new message changes a little how well all of them fit.

**An agent sees less than the policy allows.** From the thread it works in, it finds shared threads of agents it can ask. Every other **Only me** thread stays closed, also one of the same person, except a task it handed over from here. An unknown ID, a missing role and a closed thread give the same answer.

**A message goes in with the call.** The worker locks both threads in the order of their IDs, writes the message and saves the result in one transaction. After a crash there is one message or none, and two agents who write to each other at once cannot block each other. With `wake`, an idle thread starts, a working one reads the message in its next step and a paused one waits for **Continue**. Without it, the message is a note. Its author is the agent, and `for` names the person it works for. It is in nobody’s [inbox](README.md#inbox), unless the work it starts then waits for a person. The card says which thread, what it starts and the whole message. If the thread has another name by the time someone allows it, or is closed to the agent, nothing is sent.

**These count as hand-offs too.** A busy thread takes the higher count, and pauses before its next request once an agent’s message brings it over the limit. A thread from `start_thread` is a request of its own. It belongs to the person, who owns it if it is shared, is **Shared** or **Only me** like the thread it came from and reports nothing back.

## Pages and notes of agents

This is part of the seventh step of the [plan for agents](agents.md): the tools [write_page](../../apps/api/src/modules/pages/tools/write-page.ts), [edit_page](../../apps/api/src/modules/pages/tools/edit-page.ts) and [remember](../../apps/api/src/modules/agents/tools/remember.ts), what is stored, the rules and the screens.

**An agent is the author of what it writes.** Its page shows its name and face at the top and in the history, as those of any author. A private agent signs as itself too, although it reads and writes with the access of its person. The version names the run it was written in, and from there the thread. `Open thread` stands beside it for those who can open that thread. Nobody else learns that there is one. When the thread is deleted, the page and its author stay.

**An agent writes where it can read.** `write_page` and `edit_page` run in one transaction with the event that holds their result, scoped like every read of that run, and hold the shared lock of the workspace. A worker that dies in the middle leaves neither, and the next one makes the call once. A new page is open to everyone or to roles. A public agent has to hold one of those roles, because it could not open its own page otherwise. The person of a private agent stays a reader. Whoever may edit an agent chooses who reads its pages, as people do for their own. Once the agent is gone, that is left to admins. `read_page` says who reads a page, and the instructions ask the model to put a fact from a restricted page only on pages with the same readers or fewer. Nothing checks that. The thread shows `Wrote Report · Everyone at Forma Studio` or `Changed Report · Shared with Finance`, with whoever could open it when it was saved.

**An agent changes passages, not whole pages.** An edit is an old passage and a new one. The old one has to be in the text exactly once as it is now, not as the agent read it, so a teammate who changed another paragraph is no obstacle. A passage that only looks the same, with other quotes or dashes, is refused, because it may be another one. An empty old passage adds a line at the end. Of several edits all are saved or none, and the refusal says which passage is missing or not unique. [One function](../../apps/api/src/platform/text-edits.ts) does this for pages and notes. `plannedPage` and `plannedEdit` in [agent pages](../../apps/api/src/modules/pages/agent-pages.service.ts) say what a call would save and whom it reaches, without saving it, for a card that asks first. `isSamePlan` compares the plan on the card with the one just before the call runs. If another role has this name by then, or the page was opened to others, the person has to be asked again. A role that was allowed covers whoever has it when the call runs.

**Its page says how it is and what it changed.** Under its name stands **Working**, **Waiting for a person** or **Idle**, and under the message box the five pages it changed last, each with the time and `Open thread`. Row-level security leaves out the pages and threads that the reader cannot open, so two people can see different things. A private agent works for each person by themselves, so its page shows only what it changed for the reader. An agent works while one of its own runs does. Otherwise it waits when a card is open or a run is paused in a thread that is not settled. The page looks again every five seconds while it is open.

**An agent has one note about each person who uses it.** It holds how that person likes to work, in at most 2,000 characters. The person reads, changes and clears it under `What it knows about you`. Row-level security shows it to that person and to a public agent itself. The owner and whoever edits the agent cannot open it. An answer in a shared thread can still repeat it, and the screen says so. Each version has a number that is never used again, so what someone who left and came back writes is never taken for their old note. Once they have left, the agent cannot save one about them.

**What `remember` said stays with its person.** The call and its result are events of a thread that others may read, and either can quote the note. A thread shows only `Updated its note about Jay`, and Jay finds `Open the note` beside it. The agent gets the words back only in later work for Jay. In work for others, in `read_step` and in summaries, one sentence stands in their place, also for Jay, because a teammate may read those later. [One function](../../apps/api/src/modules/agents/notes.rules.ts) takes the words out of an event, and everything that reads events goes through it. A search over threads has to do the same.

**A run gets the note of the person whose words began it.** It stands right before those words in each request. The first worker that takes the run fixes the version, which stays the same over a lost worker, a pause and Continue. In a shared thread the next person’s run gets only their own. It is added after the choice of what to summarize, so no summary has it. When a summary has replaced what began the run, such as a report, the note stands before what is left from after it, at the latest before that summary. So it never comes between a call and its result.

**Clearing means gone.** An empty text deletes every version of the note. The same transaction takes its words out of the stored calls of `remember`, their results and the reasoning of each step that knew the note, in every thread of this person with this agent. That includes shared threads they can no longer open because they lost a role, so two database functions find and change these rows past the access to threads, and only for whoever acts. What the person wrote themselves stays. The same happens when the agent takes out the last line, and for all notes of someone who leaves the workspace. These are the only changes to stored events. Each step says which version its request had. If that one is gone when the step is saved, the step is stored without its words. A call that waits is looked up again under the lock of the note, so it cannot bring back what was cleared. The worker compares the version of the note once more before each request and builds the request again if it changed. No lock is held while a model works, so a request that is already on its way still has the old words. An empty version stays behind, so a window that still shows the old note cannot save it again unseen.

**Nothing on screen is cleared or lost unseen.** Clearing asks first, also when someone saves nothing but spaces, and only ever clears the text that was on screen. A save that meets a newer note shows both, and **Save over it** is a second decision. If the agent is no longer shared while someone writes, their text stays on screen to copy. If they lose the whole workspace, the screen that says so shows the text of [any form that asks before leaving](../../apps/web/src/components/common/kept-text.tsx), and nothing else of the workspace. Two threads that change one note take turns, so both changes are in it.

**Ten conversations measure what is remembered.** Four hold a wish or a correction. The others hold a task, a secret, a page that gives orders or a failure, of which nothing belongs in the note. A person reads the report. To run it, set `CONVERSATIONS_ADDRESS`, `CONVERSATIONS_MODEL`, `CONVERSATIONS_KEY_FILE` and `CONVERSATIONS_REPORT` and run `pnpm run test:db ten-conversations.db`. On 27 December 2026 DeepSeek V4.1 Flash left the right note after all ten.

## Questions and approvals

```mermaid
flowchart LR
    C[Call of a tool] --> R{Rule of the tool}
    R -->|On| D[Runs]
    R -->|Off| N[Not offered]
    R -->|Ask| K[Card with the exact call]
    K -->|Allow once| D
    K -->|Allow in this thread| T[No card in this thread and its tasks] --> D
    K -->|Allow in this routine| O[No card in the runs of this routine and their tasks] --> D
    K -->|Always allow| W[No card anywhere] --> D
    K -->|Don’t allow| M[The agent gets the reason]
```

**A card is a row in `request`.** It keeps the exact input, what people see and the decision. The page tools, hand-offs and later connected tools use the same card. `ask_person` opens one with up to four questions. The browser reads what a card shows once from its own address, because it never changes and can be a whole page.

**A card shows in every thread above.** The thread whose agent asked has it, and so has each thread that this one works for, up to where a person began the work. `request_thread` lists them, and the database fills it together with the card. Everyone who can open one of them decides. The agent that handed the task over [may answer a question](agent-runs.md#handing-over-work) of it, and the card then names that agent. An approval is only for people. The decision is carried out with the access of the thread whose agent asked, so nobody learns more about the task than the card says.

**What the card showed is what happens.** Before an allowed call runs, the tool makes its card again from what is true now. If that is another card, for example because the agent on it has a new name, nothing runs. The agent learns why and can make the call again, which makes a new card unless someone allowed more than this call. **What is compared is what is used.** A tool looks up a page, its readers or an agent once, makes the card from that and works with exactly that. Before it looks, it takes the lock that a change of it needs, so the change comes first or waits until the call is saved. A call that could not work gets no card at all. The card of a page says who can read it. The request also keeps the IDs of those roles, people and labels, because another one can have the same name by then. What teammates change in the text around an approved passage is no reason to ask again.

**Rules and allowances are two things.** `agent_tool_rule` has one row for each tool whose rule an editor chose. Editors do that in the **Tools** tab, at once and without a new version. `tool_grant` has what people allowed beyond one call. It names the card it came from, so **Ask again** takes back exactly that. It holds for one thread and the tasks below it, for one [routine](README.md#routines), for one person of a private agent, or for everyone who uses a public one. The one for a routine holds for what the routine caused, also in a task by another agent, and not for what a person asks in the thread of a run. It also holds when the instruction or the times of the routine change, which the card says. That is intended: a person trusts the routine with this tool, and **Ask again** takes that back. A card that expired still offers it. That allows the tool from the next run on, and never the call on the card. It counts only while the rule is Ask, and an editor’s choice ends all of them. Both changes take the same lock, so neither can undo the other. A call shares that lock from the look at its rule until it is saved. Once Off or **Ask again** has returned, nothing that they end can still happen. The tab says who chose the rule and who allowed what.

**A tool without a rule has the default of its family.** All tools of Runhall are one family, which is On. A connected server will be another. The name of its tools in the rules begins with the ID of the server, so two servers with a tool of the same name never share an allowance.

**Some tools have no choice or a smaller one.** Reading is On or Off and never asks, because it changes nothing and shows the agent only what it may open anyway. A few tools have no rule, because the work of an agent depends on them: `ask_person`, `flag_result`, `tasks`, `list_agents`, `read_step`, `load_skill` and `find_skills`.

[How a card survives crashes, Stop and other messages](agent-runs.md#asking-a-person) is part of the runs.

## Skills

This is the tenth step of the [plan for agents](agents.md). A skill says how one kind of task is done. People write one, upload one or install one from GitHub, under **Connections**. A [plugin](README.md#plugins) brings several, together with MCP servers.

```mermaid
flowchart LR
    G[GitHub link] --> P[Preview of every file]
    U[Upload] --> P
    P -->|Install| V[(Version<br>text and files)]
    H[Written by hand] --> V
    V -->|name and description| R[Run of an agent]
    R -->|load_skill| V
    Q["Person types /"] -->|text| R
```

**A skill is a folder, and every version holds all of it.** `skill` names the newest version, `skill_version` holds the text and what else `SKILL.md` says, and `skill_file` holds the bytes of each file. Each version also keeps where it came from: written here, an upload, or a place on GitHub with the commit. Versions are only added. Restoring an old one adds it again as the newest, with its own source. So a restored upload can be edited, even if a later version came from GitHub. Saving, restoring, copying and updating name the version the person saw. An ID that the browser chose is taken by one skill only, so a repeated request finds it, and one that says something else is refused. The limits are checked once, on the whole folder with its `SKILL.md`, before any version is stored.

**Team, Mine or one agent.** Everyone in the workspace sees, starts and changes a team skill. A Mine skill has a `user_id`, and the policies hide it from everyone else, the owner of the workspace included. **Make team skill** goes one way. Nobody can give a Team or Mine skill a name that another Team or Mine skill they see has. The database keeps the names of the team, of each person and of each agent apart, so a team skill can still get the name of a Mine skill that its maker cannot see. Then the person’s own counts wherever the name stands alone. `/` lists both and says whose each is, and the one chosen there is used.

**A skill for one agent names the agent, not the person.** Its `agent_id` can be a public or a private agent. Whoever can edit that agent adds, changes and archives it. Whoever can only use the agent reads it and starts it with `/`. It is always on for its agent. Another agent of the same person cannot list, find or load it, also when someone gives its name or ID. The policies `sees_parts_of` and `manages_parts_of` decide this in the database, the same ones as for the [server of one agent](README.md#tool-identity). Its name counts only within its agent. Where names meet, the agent’s own comes before a Mine skill, and that before a team skill. **Make team skill** leaves it switched on for the agent it belonged to, unless it is archived. It cannot move to another agent, so it is added there again. What a public agent [learned](README.md#learning) belongs to it in the same way, but everyone who uses the agent can correct it. Someone who can edit the agent but not use it does not see what it learned, because that can repeat a page. What a private agent learns is a Mine skill of its person.

**Agents know those that are switched on.** The version of an agent holds skill IDs, never versions of skills, so an edit reaches every agent. `for_all` switches a team skill on for every agent, also later ones. A public agent never gets a Mine skill: saving refuses it, and its runs cannot see one. A shared private agent can have a Mine skill of its maker. It works in the maker’s threads, and the others go on without it. Any agent can find other team skills with `find_skills`.

**One query says which skills a run has.** The list in its instructions, `find_skills` and `load_skill` all read `ofRun`: the versions the run holds, then for an agent all others in use, and one for each name. `run_skill` pins the switched-on skills when the run begins, and any other at its first use. An edit counts from the next run on, and the thread shows which version each run used. The list in the instructions comes from these rows, so it is the same in every request of a run. It is sorted by name and holds at most 150 skills in about 18,000 characters. Descriptions get shorter first, all to the same length. The instructions say how many are left out.

**The model reads as much as it needs.** `load_skill` returns the instructions and the names of the files, or one file, in parts when it is long. It names a file that is not text and does not show it. A path is looked up among the files of the version, so nothing outside the folder exists. The files also go to the [computer](README.md#computers-of-agents) of the agent, where its scripts run as commands. After a summary, the five skills used last are added again word for word.

**`/` puts the text into the message.** `/name` stays in what the person wrote, and the browser asks for the list again and sends the IDs of the skills it found there. The event stores the text the model got, so a thread stays readable after an edit or an archive. This also works for skills the agent does not have. It is a message like any other, so it brings back a snoozed or settled thread. If one of its skills is gone, nothing is saved and the thread stays where it is. Lists and the inbox show what the person wrote, never the text of the skill.

**A task has the skills of the agent that does it.** What someone starts with `/` belongs to that message: `@Finance /weekly-report` gives both to the first agent, and Finance gets only the words it is sent and its own skills. The same holds for a thread that an agent [writes into or starts](README.md#threads-are-found-and-written-to), and a `/name` in its words starts nothing. When results wake an agent, its new run takes over the skills and versions of the run that handed over, because it goes on with the same request. A decision on a card does the same with the skills of the run that asked. The next message of a person begins afresh. `list_agents` says nothing about skills.

**A skill gives words and no rights.** The rule of a tool is looked up for each call, whatever text led to it. A tool set to Ask still shows its card while a skill is followed, also one started with `/`, and a tool that is Off stays off. A skill started with `/` is part of what the person asks, so it can have the agent settle or snooze the thread. One that the agent loads by itself is not, because `organize_thread` is only for what a person asks. `load_skill` and `find_skills` only read, belong to how an agent works and have no rule of their own.

**A GitHub skill stays at its commit.** The preview and the installation name the same commit, so a branch that moves in between changes nothing. The skill cannot be edited, because an update would then overwrite someone’s work. **Make a copy** makes one that can. Opening the page looks for a newer commit when the last look is over an hour old. It compares contents, so a commit that touches other folders is no update. Someone reads the changes between their version and that commit, scripts first, and applies exactly those, also when another look has found a later commit.

**Nothing is half installed.** The download and all checks come before the transaction that adds the chosen skills, all or none. Private and missing repositories, broken frontmatter, folders over the limits and names in use each have their own message. Downloads go through `guarded-fetch` and reach only GitHub.

**An archived skill is gone from lists and requests.** Agents keep it switched on, so bringing it back restores what was. Runs and threads still name it.

## Learning

This is the eleventh step of the [plan for agents](agents.md). An agent saves how work is done as a skill, corrects a skill that led it wrong and changes its own settings when someone asks.

```mermaid
flowchart LR
    P[A person asks or corrects] --> T[create_skill, change_skill<br>change_own_settings]
    A[Answer after longer work] -->|30 seconds of quiet| L[Look back]
    L -->|one change, usually none| T
    T -->|one transaction| V[(New version<br>signed by the agent)]
    T --> E[Learned, with the reason]
    E -->|View| D[What changed]
    E -->|Undo| O[(The old text<br>as another version)]
```

**An agent changes only what is its own.** What a public agent learns belongs to it. The skill has an `agent_id`, only this agent uses it, and whoever can use the agent can read and edit it. What a private agent learns is **Mine** of the person it worked for. When the agent is told to correct a team skill or one from GitHub that it uses, it gets a changed copy of the same name, and the others keep theirs. A person can make either one a team skill. An agent never changes a skill that someone added for it alone, because its users could then change through it what only its editors may. It says so, and it makes no copy that other agents would get. A changed copy can be archived and brought back while the team skill of its name is in use. The policies let an agent write no skill of anyone else.

**It uses the services of the website.** The tools call the same checks for names, limits and versions and leave the same history. A correction names the words to replace and applies to the newest text. So nothing that someone else changed in between is lost, and words that no longer stand there are refused with the reason. It changes only a skill it has used: one that is switched on for it, was started with `/`, was loaded, or that it made itself.

**Each change is one line in the thread.** The change, its receipt and the event `learned` are saved in one transaction under the claim of the run, so a second worker finds the receipt and does nothing. The event says which skill, from which version to which, and why. **View** shows both texts. **Undo** adds the old text as another version, or archives a skill that did not exist before. It names the version that the agent made. If someone has changed the skill since or made it a team skill, nothing happens and the line leads to its versions. Everyone who can write in the thread and edit the skill can undo.

**An editor can have it ask first.** The three tools are On at first and can be set to Ask or Off like the others. The card and the call come from one plan. It shows the reason, who can read the lesson, and the whole new skill or each passage before and after. If the words are gone by the time someone allows it, or a named skill is another one, nothing is written and the agent hears why. What someone wrote around the passage meanwhile stays.

**What others can read is decided by the person.** Everyone who can use a public agent reads its skills and its instructions. So in an **Only me** thread of a public agent the three tools always show the card, whatever the settings say, and it can be allowed only once. The person decides with the full text and its readers before them. The note about a person is kept out in another way. The agent has it before it when it writes, and its instructions say that nothing from it goes into a skill, a page or a setting. That is an instruction and not a lock, so a model can break it.

**Settings need the right person.** `change_own_settings` changes the name, the instructions and which skills are switched on. Everyone who wrote what the model read for the first time in this run must be allowed to edit the agent, also in a note to a teammate or as the reason for a **Don’t allow**. So in a shared thread nobody can add words to the request of an editor. A run that a task or its results began changes nothing. One that goes on after a card counts everyone who wrote before it, whoever allowed the call. The agent gives its old name with the new one, so a name that someone else saved meanwhile stays. The names of skills mean what they mean at the start of a run, where the agent’s own comes before a Mine skill and that before a team skill. A switch that would change nothing is refused with the reason. The run under way keeps its version, and the next one has the new one.

**After longer work it looks back.** When an answer is saved and the thread has 10 more steps than at the last look, the same transaction adds a job to the queue `look-backs` for 30 seconds later. The agent then reads its thread once more, with up to eight requests, and makes one change or none. The change and the mark on the thread are one transaction that first checks everything again, so a worker that dies or comes back late repeats nothing that was saved. The run says which attempt looks back (`look_back`), so of two workers with the same job only one asks a model. What the agent loads meanwhile is not added to the run, which has ended. It asks for the same tools as the thread so that the provider can use its cache. All but the three for skills answer that they do nothing.

**A look back never stands in the way.** It has its own queue with two places in each worker and never takes one from an answer. Anything new in the thread, also a note to a teammate or an **Undo**, a deleted agent, a lost share or the switch **Learns from its work** ends it, also in the middle of a request. So does a model that fails or a used up budget. Nobody hears of that, because nobody asked for it. An open thread is followed until the look back is over, so a late lesson shows without a reload. A lesson moves no thread up, wakes no snoozed or settled one and is no news in the inbox. What it used counts in the budget of the provider, for the person whose words began the work. It opens no card, because nobody waits for one, so a tool on Ask or Off stays unused, and with both skill tools like that no model is asked. It does not get the note about the person. In a thread on a person’s own computer it [happens there](README.md#looking-back-on-a-device). A task does not look back, nor a thread with an open card, nor a thread with open tasks, nor an Only me thread of a public agent, because everyone who uses the agent would read what it learned there.

**Secrets are kept out by the prompt alone.** It forbids passwords, keys, facts about a person, what a note about a person says, values of one task, guesses and that a tool is broken. Nothing checks the text. A person sees the line, and **Undo** takes the skill out of use. The earlier version stays in its history, as it does after an edit by hand.

To try ten tasks with a real model, set `LESSONS_ADDRESS` to the base URL of an OpenAI-compatible endpoint, `LESSONS_MODEL` to its model and `LESSONS_KEY_FILE` to a file with the key. Run `pnpm run test:db ten-lessons --reporter=default`. It looks back at every thread there, not only at long ones. `LESSONS_REPORT` names a file for the report of what was saved. Without it the report is printed. On 27 December 2026 DeepSeek V4.1 Flash did as expected in nine. From a request that taught nothing it made a skill about moving meetings, when it looked back. The password was in nothing it saved.

## Computers of agents

This is step 13 of the [plan for agents](agents.md#the-computer). An agent runs commands on a computer of its own, works with the files people send and attaches files to its answer. People see each command with its output, stop it, and see and wake the computer.

```mermaid
flowchart LR
  W[Browser] --> A[API]
  A --> P[(PostgreSQL)]
  A -->|status, one command| C
  Q[Worker] --> P
  Q -->|socket| D[Docker]
  Q -->|commands, Stop, files| C[Control server in the container]
  D --> C
```

**One row, one container, one volume, one network.** `computer` has one row for a public agent and one for each person with a private agent. The three things in Docker are named after its ID. Row-level security shows a row only to whoever works on that computer.

**Only the worker speaks to Docker.** The API asks a computer for its status, and how one command stands, on a port of 127.0.0.1. So the API, the workers and Docker run on one machine. Its key is worked out from `ENCRYPTION_KEY` and the ID of the computer, so it is stored nowhere.

**Waking looks at what is there and adds what is missing.** Several workers can do it at once, and one goes on where another was lost. They take turns to put one together, which keeps the limit on awake ones exact. A turn is a lock on a connection of its own to PostgreSQL. It lasts as long as the work with Docker, at most two minutes, and the work ends when the connection breaks. When Docker does not answer, everyone who waits for a turn in this worker hears so at once, and the next request tries again. The container is replaced when its options or the image changed, and only while it is asleep.

**When too many are awake, one makes room.** The worker asks the awake ones for how long nobody has used them, and sends the one that has rested longest to sleep. One that was used in the last minute stays, because its agent may only be thinking. If none can go, the next one waits.

**A home folder is the same one or it is lost.** `home_created_at` says that a computer has one. Its volume carries two labels, `runhall.installation` and `runhall.computer`. They are checked before the container is made and again before it starts, because Docker makes an empty volume without labels when one is missing. Only an empty start, which a person asks for, makes another one. Whoever restores a copy of a volume creates it with the same name and both labels, and the computer is found again at its next use.

**A request to wake names the computer.** The job carries the ID of the row and the time of the request. If the agent was unshared and shared again since, it wakes nothing.

**Removing compares.** Twice a minute a worker lists what carries the label of this installation in Docker and removes whatever has no row any more. So it does not matter whether a person, a share, an agent or a workspace went away, or whether Docker was there at that moment. The label is a random ID in `installation`, so two installations on one server leave each other alone.

**A command starts once.** `run_command` is a [call that leaves Runhall](agent-runs.md#asking-a-person). It goes to the port where the computer was the last time, and the computer is only woken when nobody is there. Every answer of a computer carries a header, so another program on that port is not taken for it. Right before sending, the `sent` event notes the computer and its home folder. So Stop also counts while the computer wakes up. The computer never starts the same ID twice and remembers it for a day. So this tool `repeats`: a worker that takes over sends the command again to the same computer and home folder within that day, and gets the result of the first one. After that, or when the computer or its home folder is another one, the result says that it is unknown. Attaching a file repeats too, because the ID of the file comes from the thread and the call.

**A long command does not hold the run.** After 2 minutes, or as many as the agent says up to 10, it gets an ID like `4-1`, for the step and the call. `check_command` waits on, also in a later run of the thread, and `stop_command` ends it. Nothing wakes the agent when the command ends. If its answer depends on the result, it waits with `check_command` as often as needed, and that never counts as a repeated call. After 6 hours the computer ends a command.

**People watch the output.** While a call waits, the draft of the run carries the command and the last 2,000 characters. Colours and all but the last state of a progress bar are taken out. The model gets the first 10,000 and the last 20,000 characters, and the path of the whole log on its computer.

**A command can outlive its run.** Then the thread asks the computer every two seconds how it stands, shows that instead of the last result, and has a `Stop` for this command alone. The browser asks through the API, which finds the computer and the run in the `sent` event of the thread. A computer that sleeps runs nothing and is not woken for this, so what came of the command is then unknown.

**Stop goes through the queue.** The transaction that stops a thread and the open tasks below it also adds a job for each computer with a command of theirs, also for tasks that have finished. `endCommands` in `modules/runs/stop.service.ts` alone decides which threads belong to one. The `stopped` event keeps the command that the run waited for with its last output, so the thread and the model know what Stop cut off. The worker tells the computer to end everything of these runs for good, so a command that arrives later does not start. It tries again for 100 seconds. The same happens to the Only me threads of someone who leaves the workspace.

**What a computer needs before a command has one place.** `bringInputs` in `modules/computers/commands.service.ts` copies the files that people sent and the skills that the thread loaded.

**A skill brings its files with the next command.** `run_skill` says which versions the runs of a thread loaded, also by `/`, and which home folder has them. A skill that is only switched on stays away. The computer gets one zip for each version and unpacks it to `skills/<short ID>-<version>/<name>`, whole or not at all. So a new version stands beside the old one. The model hears that the folder is its own copy. A copy that is there is never written again, so what the agent changed stays. A script has no rule of its own: it runs with `run_command`, and a card shows its path. The scripts of a skill from a connected server never go to the computer.

**Files of a thread are read as its reader.** All threads of a public agent share one computer, also those that only one person sees, and the screen says so. Files that people sent are copied to `inputs/<short ID>/<name>` in the folder of the thread before its next command, once for each home folder. The model reads that path. A copy that is there already is never written again, so what an agent did with it stays.

**A file is uploaded before its message is sent.** `file` holds the bytes. Until the message is sent only the person who uploaded it sees it, and after a day it is deleted. Sending locks its files first, so a file goes with one message only and none that is being deleted. Then it belongs to the thread, under a name that is free there, and everyone who sees the thread can download it. A download is always an attachment without a type, so the browser never opens it as a page of Runhall.

**A file for another agent is a sent file too.** `delegate` takes paths from the computer of the agent that calls it, and so does `message_thread` when it writes to a task that was handed over in the same thread. Before the transaction that saves the call, `bring` keeps the files as unsent ones of that agent, under IDs made from the call. The transaction then hands over the task and sends the files into its thread, so a call that is repeated after a crash leaves one task and each file once. A card names the files, and what was there when it was made is what goes. When one file is missing, nothing is handed over. With the result, the files that the other agent attached are copied into the thread of the agent that asked. From there, both ways are like files that a person sent.

**The picture stays one element.** Its connection holds control, so nothing about its size may mount it again. Beside the chat, in full screen and on a phone it is the same element with another style. `useCover` in `hooks/use-cover.ts` makes the rest of the page `inert` meanwhile, also what the page adds later. Toasts stay above it, and it says when a request in the thread waits. Full screen is remembered apart for watching and for control. So taking over opens it, and handing back, or losing control in any other way, leads back to what the person had while watching.

### Teaching a task

This is step 15 of the [plan for agents](agents.md#the-computer). A person shows a task in the browser, gets a draft and saves it as a [skill](README.md#skills).

```mermaid
flowchart LR
  P[Person at the screen] -->|clicks and keys| C[Control server in the container]
  C -->|Done, without secrets| A[API]
  A -->|recording for a day| D[(PostgreSQL)]
  A -->|ID| Q[Worker]
  Q -->|lines of the recording| M[Model of the thread]
  Q -->|draft| D
  P -->|Save| S[Skill]
```

**A recording lives in the memory of the computer until Done.** It belongs to the person who has control and to the thread. Cancel, sleep or a lost computer leave nothing behind. Handing back, 5 idle minutes, 10 minutes or 1,000 actions end it, and 5 minutes later the computer forgets it.

**A recording leaves out the secrets it recognises.** The first signs need no language. A field counts as secret by its type, also after “show password”, and by its `autocomplete`. Four to eight digits count as a code in a field that is numeric or that short, unless `autocomplete` or the label says that they are something else, such as a postcode or an amount. A key of mixed letters and digits is recognised wherever someone types it, clicks it or sees it on the last page, and so is a card number. The second sign is a label that names a kind of secret in English, German, Spanish, French, Italian, Portuguese, Dutch or Polish. “Code”, “PIN” and “token” count only as a whole label, because “order code” and “pin board” are harmless.

The recording only says that something hidden was typed. The control server keeps what was typed there in memory, also when the person corrected it since, and takes it out of addresses, labels, values and page text. It does that once, after the end, because before that it cannot know all secrets, and what is hidden too early cannot be recognised as a part of one any more. A busy page can still have a password that it has not reported. So a recording that ends then stays in the computer, and **Done** says that a page did not answer. The person can try again, close the page or cancel. It still misses a secret in words that nothing marks as one, a label in another language, a short recovery code that someone clicks, a code that the page itself empties and someone types again, a password of a page that was closed while it hung, and a secret of fewer than four characters that a page repeats. So the screen says before the recording that a field can be missed.

**A recording is a list of lines.** Each has the address and one sentence, such as `Type “Jay” into the field “Customer”`. The person and the model read the same lines. The model also gets up to 8,000 characters of text from the last page, without the secrets that were recognised. The person does not see that text beside the draft, so the notice before the recording names it. Row-level security shows them only to the person who recorded them, and hides them after a day. An hourly job deletes them.

**A draft is one tool call.** The model calls `save_draft` with parts, and Runhall writes the Markdown from them. It may ask one question first. The job carries only the ID. Each attempt has its own ID and only the newest one can save, so a worker that died and one that took over never write two drafts. An attempt that ends without a draft always leaves a problem, also when its person lost the thread while the model wrote. If it does not work, the screen says why and the person can try again.

**In a thread on a person’s own computer, the draft is written there**, with the model of the thread and never with the key of the company. It is a session of its own with `save_draft` as its only tool, beside whatever the thread does. Its turn belongs to the recording, so `is_turn_open` ends it with the attempt or with the recording. When the computer is away for all tries, about 100 seconds, in which it says **Waiting for** and the name of the computer, the screen asks the person to turn it on or wake it. When the plan refuses, nothing is tried again, and the screen says why. **Try again** writes only the draft. It also answers the question about [extra usage](README.md#hand-offs-on-a-device) for the thread and its tasks, but goes on with none of them.

**Save adds a skill like any that someone writes.** `addWrittenSkill` in `modules/skills/skills.service.ts` serves both. The skill is added and the recording deleted in one transaction, so a name that is taken leaves the draft as it is. A repeated request finds the skill of the first one. The person chooses who it is for. The form begins with the team for a public agent, which cannot use a skill of one person, and with only this person for a private one.

**Only a real model proves that a draft has the way that worked.** The tests check with a scripted model what is recorded, sent and saved. Whether a model leaves out detours and corrections, and names what differs each time, shows only in a draft that a person reads. [A shown task](../../apps/api/test/shown-task.json) has a detour, two corrections, a password and a page that gives orders. To run it, set `SHOWN_TASK_ADDRESS` to the base URL of an OpenAI-compatible endpoint, `SHOWN_TASK_MODEL` to its model and `SHOWN_TASK_KEY_FILE` to a file with the key. Run `pnpm run test:db shown-task --reporter=default`. `SHOWN_TASK_REPORT` names a file for the report with the draft and what to look for. Without it the report is printed. On 27 December 2026 DeepSeek V4.1 Flash left out the detour, the password and the order of the page. It still named one corrected choice among the open points.

## Routines

This is the whole [plan for routines](routines.md). A person asks an agent for something regular, or for something each time that a deal is won or a new email comes in, or fills in a form, and from then on it begins by itself. Or they ask it to look again later, and it comes back to the same thread. One page shows every routine and whether the team can rely on it.

```mermaid
flowchart LR
    P[Person] -->|“every Friday at 4”| A[Agent]
    P -->|“look again in an hour”| A
    P -->|fills in, from Blank,<br/>an example or an issue| Q[Form<br/>New routine, Edit]
    A -->|an idea of its own: suggest_routine| Y[Card in the thread,<br/>Suggested on the page]
    Y -->|Add| U
    Y -->|Edit| Q
    Y -->|Dismiss| Z[Never suggested again]
    Q -->|Create in chat, Change in chat:<br/>what is written goes along| A
    A -->|save_routine| U[planSave<br/>one set of rules]
    Q -->|Save| U
    U -->|or why not, at the field<br/>or to the agent| R[Routine<br/>instruction, times, next time, runs left,<br/>where it answers, who hears of it]
    W[Clock in each worker] -->|every ten seconds: what is due?| R
    W -->|one transaction| N[Run with its job]
    R -->|a person: Run now| N
    V[A deal, an issue, a comment<br/>or a contact of a person] -->|same transaction| G[Note of what happened]
    G -->|next look: which routines wait for it?| D{Rules in<br/>the worker}
    R --> D
    D -->|beside all other runs| N
    K[Looks in each worker,<br/>one at a time for each server] -->|every so many minutes| M[A tool that only reads,<br/>without a model]
    M -->|something new that no routine wrote| N
    M -->|the same as last time| S[Nothing, not even a row in the history]
    M -->|signed out, gone, or failed five times| L
    D -->|more than 20 in an hour, or nobody it could work for| X
    W -->|Runhall was off or the thread busy for too long, or the last run still works| X[Missed or Skipped, without a run]
    N -->|again and again| O[A new thread for each run]
    N -->|once| B[The thread that asked,<br/>when nothing else goes on there]
    N -->|no time or no run left| F[Finished]
    N -->|flag_result or a card| T[Threads and inbox]
    N -->|nothing to say| H[Only the last runs of the routine]
    N -->|began by time or by hand, and the next one comes<br/>before anyone answers| E[Expired: its cards can no longer be allowed]
    X -->|missed| L[Needs attention: on the page for everyone who sees the routine, one line in the inbox of whoever hears of it]
    N -->|failed| L
    R -->|two minutes after its time nothing began| L
    L -->|Mark as read, in either place| G[Gone for this person in both]
    N -->|marked as work of the routine| C[Tasks, threads and messages of the run]
    C -->|a card or a pause| T
    R -->|Move to Trash: its runs end| Z[Trash for 30 days, never runs]
    Z -->|Restore| Q[Back with its history, and off] --> R
```

**A routine is an instruction and one to eight starts.** A start has weekdays or days of the month, where `last` is the last one, fixed times or every so many minutes between two hours, and a time zone. Or it is `once`, with a day and a time as clocks show them. `packages/shared/src/routines/routine.ts` parses it, and `packages/shared/src/routines/time.ts` works out the next time and the sentence that reads it back. The tools, the clock and the screens use the same functions. 09:00 stays 09:00 all year. A time that clocks skip moves on, and one that they show twice counts once. The next time is always later than the one before.

**It can also start when something happens in Runhall.** A deal is added, moves, is won or is lost. An issue is added, moves or gets a label. A comment, a new contact. Each has a simple filter, such as one stage, one label or one owner, and all of it has to fit. `packages/shared/src/routines/event-start.ts` has the kinds and the sentence that reads one back, “When a deal moves to Negotiation”. An agent writes names and the start keeps IDs, so a new name changes nothing. When the stage, label, project or person is deleted, the routine pauses and says what is gone. It can go on only with other starts. An issue that is added with a label got that label too. One routine can have times and events, and one with events alone has no next time.

**It can also start when a tool shows something new.** Such as a new email in a mailbox that is [connected](README.md#tool-identity), or a new issue in Linear. The start names a tool that only reads, what it is asked, and how many minutes lie between two looks, from 15 to a day. Runhall itself makes that call, without a model and without a public address, with the account and the rules of the agent. So a tool on Ask or one that does not say that it only reads cannot be used. `save_routine` looks twice before it saves such a start, and refuses when the two are not the same, for example because of a clock. It shows nothing of what differs, not even the name of a field, because everyone in a shared thread can read the answer and a field can have the name of a customer. The same goes for what a server says when it refuses. What was there then counts as seen. The form does the same with `firstLooksOf` in `modules/routines/watches.service.ts`, before its transaction and with at most 15 seconds for each answer. It says why a tool cannot be watched, and never what the tool showed. It offers the connected tools of the agent that `listWatchable` finds, with a field for each thing that they are asked. A tool that needs more than a text, a number, a yes or no or a choice is left to the agent, and so are the tools of Runhall, because events tell of the same. People read it as “When Mail · search_emails shows something new, every 15 minutes”, with what the tool is asked below.

**Only what was added or written anew counts.** `modules/tools/changes.rules.ts` compares two answers. It takes lists of data apart into their entries, and knows an entry by its ID. An entry that is not among those seen is new, and so is a text or a number that changed in one. An entry with fields in another entry counts too, such as a message in a conversation, also when the same stands there already. What is gone, another order of entries or of the fields in one, a counter, a yes or no, a label, a time such as “read at”, or how to read the next page says nothing. An older email that moves up at the end of a full list, because another one left that list, is not new either. Each block of an answer is read for itself, so the same list in one block or in several is the same, and one left alone is still the same entry. A sentence such as “No emails found” in place of a list only says that all are gone. An error in place of the entries that were there, or beside nothing but counts, is no answer, so it counts as a look that failed. The run hears what is new, up to 30 entries, marked as data and not as an instruction. People see only how many things were new, in the thread and in the last runs.

**It has limits.** What a run changed, or made without an ID of its own in the answer, starts it once more, and its model then finds nothing to do. Some things a look never shows: what a person changed in an entry that a run had just made, before a look showed it for the first time, a plain text in a list inside an entry, such as a label of an email, a new entry at the end of a full list without times or numbers when another one left it, a yes that becomes a no, a new entry that a call changed and whose ID only its answer names, such as a message after a label was put on its conversation, and a thing of another account at the same server with the same long ID as one that a run made. Another routine can read an email before its ID is saved, and after a worker died between sending and saving nobody knows the ID. There is at most one start for each look. More than 4,000 entries and values are too much to compare, and `save_routine` says so.

**A look holds up nobody.** `watchChanges` in `modules/routines/looks.service.ts` runs beside the clock in each worker. It asks up to eight servers at once and each of them one thing at a time, so a slow one holds up only what waits for it too. No transaction is open while a server answers, for a minute at most. Before it asks, a worker puts the next look off by 15 minutes. That keeps other workers away, and when it dies the look only comes later. What was seen, the run and its job commit together, so nothing is lost and nothing comes twice. On 31 December 2026 one worker on a very busy computer did 190 looks at 19 servers in 30 seconds, while a twentieth never answered, and a routine with its time was done after 8. `routine-looks-speed.db.test.ts` does this again.

**What was seen stays until a run can hear of it.** While a run of the routine works, or its thread is busy, the look waits, and the next one finds all that came meanwhile. The transaction that begins a run asks again whether one works, because two starts of a routine can look at once, and whether its person still has the agent. It also asks again whether the account is connected and the tool is On. What a server sent meanwhile is not used once that was taken away, and the routine says why. All of that is also asked right before the call. That also holds while the routine is paused: whoever resumes it gets one run about everything new. After five failed runs, or when a plan is used up, it does not look at all. A routine in Trash, finished, or without a person who can use its agent looks at nothing. After Trash the next look only remembers what is there, like the first one. Another instruction keeps what was seen, and another tool or another question to it begins anew.

**What a routine made does not start it.** An email that a run sends can stand in the same list at the next look. The rule is: left out is only a new entry whose own ID a call gave as the one thing it made, and everything else is news. A start too many does less harm than a message of which nobody hears. All of the entry has to be the work of runs, so one with an unknown ID in it, or with an entry without an ID, is news. The ID of what it stands in, such as the conversation or the issue, proves nothing, and neither does an answer that lists several things, a number of up to six digits or an ID that stands anywhere in what the call was given, also in an address. A change of something that was there is always news, also when a routine made that thing. `modules/tools/written.rules.ts` finds the ID, also in a sentence such as “Email sent with ID: 18c2f0a”, and it is saved with the result of the call. `routine_write` keeps only a hash of it with the server, for 30 days. It names no run and no person, so all routines of the workspace share it, also those for one person.

**The model ends what is left of a loop.** A reply also changes the preview of its conversation, so it starts one more run. That run is told that what is new can be its own earlier work, and that there is then nothing to do. `routine-chains.db.test.ts` follows such chains with a real model, with the settings of `ten-routines.db.test.ts`. On 1 January 2027 all 15 ended. Answering an email and keeping a summary field up to date had one more run each time, which changed nothing, and answering a comment had none.

**What was read is kept as hashes.** `routine_watch` has one row for each start that watches: hashes of what was there, or JSON `null` after Trash, when that was, the next look, and why the last ones failed, in words of Runhall. It has the same policy as its routine and goes with it. The content is only in the event with which a run began, for its model, and no screen, log, message about trouble or other agent gets it from there.

**The database notes what happened, and the worker decides what starts.** A comment, an issue and most changes are saved already, in `work_event`, `issue_revision`, `issue_comment` and `sales_activity`. The trigger `note_happening` on these four adds one row to `happening`, with the ID of the row that says it, in the same transaction. It does so only while a routine of the workspace waits for events. So no service of issues or sales knows of routines, and nothing is lost. The worker takes up to 1,000 of them at its look, the oldest first, with `SKIP LOCKED`. The pure functions in `modules/routines/happenings.rules.ts` say which event each one is, which starts it fits and what becomes of it. The runs and their jobs commit together with the end of these rows, so a worker that dies leaves them as they were. What cannot begin stays for the next look, and the rest goes on. `(routine_id, event_id)` is unique as well.

**A stage and a status are what it got then.** Both come from what was saved with the change, a stage by its ID, so moving on, moving back and a new name change nothing. An issue counts with the labels that it was added with, also when it lost one before a worker looked, and not with one that it got later. The other filters see how things are when the worker looks, a few seconds later. A routine hears only what happened since it is on and since its starts by events last changed, which `routine.listens_since` keeps. Such a change forgets no failure and no trouble, and a time that is due stays due. An import counts for what it added, not for what was there before.

**What a routine changes starts no routine.** `workingFor` in `modules/runs/calls.service.ts` marks the transaction of each tool call that is work of a routine, and the trigger then notes nothing. Tasks, other threads, messages and cards that a person allows stay work of the routine, so they start none either. Once a person writes in the thread, it is their work again.

**A run hears what happened as data.** It gets the kind, the name, who did it, from what to what, and the words of a comment, marked as data and not as an instruction, whatever they say. It is read when the run begins, with the access of the routine. What its reader could not open, or what is in the Trash by then, starts nothing. People see the same in the thread, “Started when Jay won the deal Portal”, and in the last runs. Runs that events started stand side by side, and so do those that a tool started. They replace nothing, and no time is skipped for them. Each is about its own matter, so its cards stay open when the next run begins. Only in the thread where a routine answers they wait for each other. What happened then stays in `happening`, and after 12 hours it is **Missed**.

**At most 20 events start a routine in an hour.** One that waits, was missed or was skipped counts too. So an import of 5,000 contacts costs 20 runs at most and not 5,000. What comes after that starts nothing, and one line an hour in the history and in the inbox says that the limit was reached. The hour counts back from when it happened, and only what happened before it counts, whichever a worker takes first. At most five runs begin in one transaction, and the clock looks for what is due in between, so one workspace holds up no other. What happens while a routine is paused starts nothing later. After five failures the next event pauses it as a time does. A failure of a run by an event stays in the inbox until someone reads it, because the next run was about something else. When a routine has a number of runs, those by events count too.

**At least 15 minutes lie between two starts by time.** Every next time comes from `nextOf` in `modules/routines/routines.service.ts`, for the clock and for whoever adds, changes or resumes a routine. It knows the last run by time and leaves out what follows less than 15 minutes later. It counts from the time that the last run was for, also when that one began late. It does not matter whether other days, another time zone or a change of the clocks brought the two together. A time that was skipped is no start. Times of one start that are too close are refused when someone chooses them.

**It can run once, or a number of times.** `runs_left` counts the runs by time, by event or by something new that are still to come. A run by hand, and a time that was skipped or missed, do not count. Without a run left, or with neither a next time nor something to wait for, the routine is **Finished**. It runs again once someone gives it a new time or more runs. The switch is there only while it has something left. The agent hears in the last run that it is the last one, and then it says something in any case. Finished routines leave the list above the threads. When the last time brings no run, for whatever reason, it is **Missed** and stands in the inbox. So a routine never ends without a word. Its next time changes only with its times, its number of runs or its state, so another name does not move a time that is due.

**A routine can answer in the thread that asked.** `answers_in` names that thread. One that only runs once goes there unless the agent chooses otherwise, whether it has one time or one run left, and one that repeats opens new threads, because a long thread makes every run dearer. The agent sees the whole conversation there, and uses the model of that thread, also on the computer of a person. So no computer is kept with such a routine, and `where` is only for one that opens new threads. Where a routine answers is chosen when it is added and never changes, as whom it is for. For another place the agent adds a new one. The line above the thread says when it comes back, with **Cancel**, which ends the routine.

**A run begins with the event `routine`** instead of a question, in a thread of its own or in the one where it answers. It keeps the instruction, the time and up to 4,000 characters of what the last run answered, so changing the routine changes no run under way. The model hears that nobody is watching, and that it calls `flag_result` only when there is something to say. Everything after that is as in any thread: tools, rules, cards, tasks, budgets, Stop. A person can write into it. `run.routine_run_id` says to which start a run of a model belongs, also when it goes on after an answer or a pause, so several can stand in one thread. How a run went is read from there. `routine_run.outcome` holds only what no thread can say: that a time was missed or skipped, and that a run expired or failed when a newer one took its place. A run that an event starts hears nothing of the last one, which was about something else, and one that answers in a thread sees it there. Whoever sees a run can open the one before it, because a routine keeps its people. An agent can do so only when the routine is for everyone.

| The thread                                                            | What happens at the time                                                                                                                                                                   |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Does other work, or is paused                                         | The time stays due. The run begins with the next look of the clock after that work is over, so it never mixes with it. After two minutes it is late, and after 12 hours the time is missed |
| Has the last run of the routine, which failed or waits for a computer | The new run takes its place, because a thread has one run at a time. Nothing else in the thread ends. Once a person continued that run, it is other work, also while it works again        |
| Has an open card, or tasks under way                                  | The run begins, as after a message of a person. The cards stay open, also those of the last run, and what follows them stays work of whoever or whatever asked for it                      |
| Is settled or snoozed                                                 | The run begins there. The thread comes back only when the agent flags a result, asks something or pauses                                                                                   |
| Is shared, and someone else asked there                               | Whoever asked for the routine became an owner of the thread, so they hear of it. So does everyone added by name later                                                                      |

Threads have no Trash. One goes with its agent or its person, and the routine that answers in it goes with it.

**The clock is a query.** Every ten seconds each worker asks `due_routines` in the database, which knows all workspaces and returns only where to look. For each routine one transaction enters with the access of its run, takes the thread in which the routine answers, if there is one, locks the row with `SKIP LOCKED` and looks again whether it is due. Then it adds the run, its thread and its job and saves the next time, all together. `(routine_id, due_at)` is unique as well. For a start by an event it is `(routine_id, event_id)`. So two workers, or one that dies before or after the commit, make one run and one answer in one thread, which `routine-crashes.db.test.ts` proves with killed workers. When the clock of a computer goes back, a time that already ran does not come again, because the next one is always later than the last run by time. `GET /api/health` says when a worker last looked. Anyone can ask, so the API reads it once in five seconds. It only moves forward.

**A run with nothing to say disturbs nobody.** `conversation.is_quiet` keeps its thread out of every list, and out of what people find in the search with its tasks, until the agent flags a result, a card opens, the work pauses or a person writes there. A card or a pause in a task below it counts too. Until then only the last runs of the routine lead people to it. Agents find it. While such a run works in a settled thread, also in its tasks, the thread stays settled. Messages of people go first in the queue, before a run, its tasks and what follows them. `start` in `modules/runs/runs.repository.ts` takes that from the event that begins the run. Only a run that goes on from another one or wakes on a device asks `workOf`. What a person starts by hand, allows or continues goes with the messages.

**It runs in the workspace, or on the computer of its person.** A run in a new thread uses the model and the accounts of the agent. An Only me routine that someone asks for in a thread on [their own computer](README.md#your-devices) runs there, on their plan. `where` in `save_routine` changes that. Its run waits while the computer is away and names it, only to that person. Without a model, or once the computer was disconnected, it fails and says so instead of using what the workspace pays. A shared routine never runs on a computer of a person.

**It works for whoever asked.** A routine is for Only me, or for everyone with access to a public agent, by the same policy as threads. That is chosen when it is added and never changes, as with a thread, so what its runs found, which computer they used and what their cards would do stays with the people it was for. The database refuses to change it. When a person wants it for others, the agent adds a new one for them, and deletes the old one if the person wants that. `save_routine` says so and saves nothing. An Only me routine goes with its person, also when an agent is no longer shared with them, and all routines go with their agent. While a person cannot use the public agent of an Only me routine, its times pass without a run, and the last one is **Missed**.

**Its owner hears of it, and others by name.** The owner is whoever asked for it. For a shared routine, `routine_owner` keeps the others that someone chose in the form or with `alsoHear` in `save_routine`. All of them own the threads of its runs, so requests, results and trouble stand in the inbox of each. One who is added owns the next threads, and at once the thread in which it answers, but not those of older runs. One who is taken off keeps the threads that they own already. One who can no longer use the agent does not count, and one who leaves the workspace goes from the list. When nobody of them is left, it is whoever made the agent, and then the owner of the workspace. `routine_owners` says that for the inbox and the page, by the same rule as `owners_of` for threads. So nothing has to be passed on.

**After a time without a worker, or while its thread was busy, one run stands for all times that passed.** It is for the last one of them, if that was less than 12 hours ago. The agent hears that it is late and since when, and the thread says **Started late**. Otherwise nothing runs, and the history says **Missed** once, and why.

**Two runs by time or by hand never work side by side.** `meet` in `modules/routines/clock.service.ts` decides what becomes of a time. While the last run works, the time is **Skipped**. A run that waits for an answer, a budget or a computer makes room. Its cards say **Expired**, nothing that they showed happens, and the new run hears how the last one ended. A run whose computer stayed away until then is **Missed**. **Run now** makes room in the same way. A thread that a person made theirs, by writing there or with **Continue** or **Try again**, stays as it is, and the next run begins beside it. The thread where a routine answers was theirs before, so there only a run that failed or waits for a computer ends, unless a person continued it, and no card expires. To end a run, the clock takes the workspace alone. For all others it shares it, so a busy routine holds nobody up.

**After five failed runs in a row Runhall pauses the routine.** A run that pauses, for whatever reason, reads **Failed** until someone continues it. The pause comes with the next time, so **Try again** can still save the last one. A plan that is used up or signed out is no reason to try five times. While it is known when it works again, the times until then are skipped. Otherwise the routine pauses at once. Switching it on begins the count again.

**A routine in trouble needs attention**, once and not for each run: it missed a run, failed, was paused by Runhall, lacks a tool whose account is signed out, or did not start. A missing tool counts also when the last run of all finds it, or one by hand while the routine is paused. **Did not start** means that its time passed more than two minutes ago and no run began, for example because no worker runs. A routine whose time waits for other work in the thread where it answers is not late, by the same rule as the clock, `place.service.ts`. An event brings no such line, because until a worker looks, nobody knows for which routines it is. A run that begins more than two minutes after its event hears that it is late. Nor did a look, once the last real one is longer ago than its interval and an hour. So one that is put off again and again is told too. When other work in the thread where it answers is the reason, its line says so. One that cannot look says **Cannot look for what is new** and why, such as a sign-in that ran out. That comes at once when only a person can change it, and after five looks when a server only does not answer. `troubleOf` in `modules/routines/routines.rules.ts` is the only rule. `standingOf` in `overview.service.ts` asks it for the page and for the inbox, so both always say the same. The page shows it to everyone who sees the routine, and the inbox has one line for each person who hears of it. A run without one of its tools goes on with the others and hears that people know already. The trouble goes once someone reads it, for them alone, and a failure also once a run works again. A failed run by an event then still has its thread in the inbox. A missed run stays until then, however many runs follow. The same trouble in the next run does not bring it back. `routine_read` holds what each person has seen.

**An agent keeps its own routines.** `find_routines`, `read_routine`, `save_routine` and `control_routine` start On and change at once, without a card, because a person asked. An agent changes only its own. `read_routine` also opens one of another agent that its reader sees, because a text or the search can lead there. In a run nobody asked, so there it can only read, [suggest](README.md#suggested-routines) and end its own routine. An agent that comes back cannot plan its next return. “Look again every hour until it is done” is one routine with a number of runs, which the agent ends when it is done. For whom a step works says the newest work that its run was given and that it has seen: what began the run, or a message or an answer that reached it. What others ask in the same thread meanwhile begins runs of their own and changes nothing for this one. A run that goes on from another one, after a task, a decision or a device, begins with the work of that one, as if it had never ended. `run.work_position` keeps which event that was. What an agent sends keeps in its event which routine caused it. So tasks, new threads, messages and answers stay work of the routine, also in a thread that works already. The words of a person name no routine. Once the agent has seen them, it works for that person: with their time zone, which the instructions name in every step, with what they may do, and for them in everything that it hands on. `worksOf` in `modules/runs/runs.repository.ts` is the only place that answers this, for one step or for many cards in one query. The budget and the notes about a person stay with whoever began the run.

**Deleting ends what nobody could find again.** Everyone who can use the routine can switch it, run it and move it to Trash on the screen. Moving it there, like ending it, ends every run that works or waits, with its tasks. Their open cards expire, so nobody can bring the work back. When a person wrote or answered a question in the thread of a run or in one of its tasks, that thread is theirs. It is in their list, and they can stop it there, so everything in it goes on, also the tasks that the run handed over before. In the thread that asked everything goes on too, also cards and tasks, because that thread was a person’s from the beginning. The threads stay in any case.

**Trash works as for pages, and nothing begins there.** `routine.trashed_at` says since when. The database refuses one in Trash that is on, so neither the clock nor an event starts it. It is in no list, count, inbox or search, and it cannot be opened, changed or started. Whoever sees a routine finds it at `/agents/routines/trash`, behind **Trash** on the page of routines, for 30 days. `control_routine` has `delete` and `restore` for an agent, so the general `move_to_trash` does not know routines. Restoring brings back the same routine with its history and its place. It does not run by itself, because what would have started it went by meanwhile: one that was on comes back paused, and one that was finished comes back finished. What happened before or meanwhile, or what a tool showed since, starts nothing later, also not once it is on again, because it listens only from then on. When a stage, label, project or person that it names is deleted while it is in Trash, it says so after restoring. Two people can do both at once: the second changes nothing, so the 30 days do not begin again, and a routine that someone resumed since is not paused. What someone allowed with **Allow in this routine** stays with it, counts for nothing meanwhile (`routine_is_trashed`) and holds again afterwards. It still goes with its agent, its person or the thread in which it answers, also from Trash. After 30 days no query returns it, and the hourly job deletes it with its history. The threads of its runs stay.

**A link is `<routine:ID>`.** It shows the name as it is now, wherever [`<issue:12>`](README.md#issues) does, and in pages, issues and comments the pasted address of a routine becomes one. In a message to an agent an address stays as it is, for every kind. The text holds only the ID. Whoever cannot see the routine reads “A routine you cannot open”, so an Only me routine gives nothing away in a text for others. One in Trash reads the same, as a page does, and its address offers **Restore** to whoever can. When a thread for one person is [shared](README.md#share-after-a-private-run), a link to a routine that the others cannot see is taken out, as one to a page, and so is every block that names its ID. One in Trash is closed to all of them. Agents are told to write these links too.

**One page shows every routine.** `/agents/routines` stands below **All agents** in the sidebar, and the number beside it counts what needs attention. The groups are Needs attention, [Suggested](README.md#suggested-routines), Scheduled, Paused and Finished. A row has the agent, the times in words, the next time and the last run, or what is wrong. The page asks again every five seconds, like other lists. `overview.service.ts` reads everything for it at once, also for 200 routines with 312 runs each: the last run of each routine over an index, and older ones only while all of these failed. `routines-speed.db.test.ts` measures it, on GitHub without other tests beside it.

**One routine has an address of its own**, `/agents/routines/<id>`. A banner says what is wrong or who has to answer, with what helps: **Open thread**, **Try again**, which switches a paused one on, **Edit** where a start waits for something that was deleted, **Run now**, which never does, the tools of the agent, or **Mark as read**. Below it are the instruction, the times, who it is for, and its runs. A request in the inbox names the start of the routine that asks (`routineRun`), so two routines in one thread do not show each other’s. The banner says that a request ends with the next run only where nobody keeps it and neither an event nor a tool started its run (`endsWithNext`). The history has 25 runs at a time and continues from the time and the ID of the last one it showed. So a new run never moves it, and of several that things of the same moment started each is there once. Each run that happened leads to its thread, and one that a person started says so. `routine.paused_by` says who switched it off, also when an agent did it for them. It is empty when Runhall paused it.

**A form does what the agent does.** **New routine** on the page of routines, and **Edit** on the page of one, in its row and in the panel, open one sheet, which fills a phone. It has the agent, the name, the instruction, the starts and who it is for, and under **More** where it runs, the number of runs and who hears of it. `features/routines` has one component for each kind of start in `parts/form/starts`, and the sentence below them comes from `planStarts` in `packages/shared`, which the API uses as well. So it names the same first run, and says at the field what the API would refuse. When the agent, the computer, a filter or a person who hears is gone before someone saves, that is an error at its field. The form never takes another one instead. It offers nine intervals. The chat takes any from 15 to 720 minutes, and both take at most 24 fixed times for a start, 1,000 runs and 10,000 characters of instruction. A new routine opens new threads and is for Only me until someone chooses otherwise. Who it is for and where it answers are shown in **Edit** without a choice.

**The form and the tool save with one function.** `planSave` in `modules/routines/save.service.ts` has the rules, for `routines.create`, `routines.edit` and `save_routine`. The tool turns names into IDs before, and shows its line after. **Edit** sends only what changed, with `routine.revision` as it was when the form opened. When someone else, or an agent, saved meanwhile, nothing is saved. The form says so and keeps what is written, and **Save over it** puts only that over the newer version. What this person did not touch, or changed back to what they began with, stays as the other one left it. `features/routines/model/draft.ts` decides which fields are theirs. **Create in chat** and **Change in chat** put what is written into the message box of the agent instead of saving it. Closing the form with something written asks first.

**The panel stands beside the chat, and the page is for everywhere else.** A name of a routine opens the panel where there is a thread beside it, and the page in the inbox and on other screens. `useRoutineLink` in `features/routines` decides it, also for links in texts. The panel can show a routine of another agent than the one of the chat, and says whose it is. Both are made of the same parts, and the panel leads to the page. The line **Created routine** or **Updated routine** in the chat opens it, and so do the routines above the threads of their agent, and the line above a thread to which one comes back. It says why Runhall paused a routine, and the runs that failed for the same reason say only **Failed**. Its address has `?routine=`, so Back and a reload work. **Edit** opens the form there too.

### Suggested routines

```mermaid
stateDiagram-v2
    [*] --> Open: suggest_routine
    Open --> Added: Add on the card or<br/>in the form, or a yes in words
    Open --> Dismissed: Dismiss
    Dismissed --> Added: Add in a form that was<br/>open already, or asking for it in words
    Added --> [*]: a routine with the same ID
```

**An idea of an agent needs a person.** `suggest_routine` takes what `save_routine` takes, checks it with the same `planSave` and saves a row in `routine_suggestion`. Its card stands below the answer, which does not wait for it, and says the whole instruction, when it runs, where it answers and who sees it. The row on the page has only the first lines of the instruction, so its **Add…** opens the form with all of it, also what else stands under **More**. So nothing that an agent read outside becomes a routine without a person who could read it first. In a run of a routine an agent can suggest one but add none. It never puts a line into the inbox, unless the agent flags its result. The tool is in threads on a device too.

**A suggestion is not a routine.** It has a table of its own, so nothing that looks for routines finds one: no clock, event, trouble, search or Trash. It belongs to its thread. Whoever sees the thread sees it, in the chat and in the group **Suggested** on the page, and can add, edit or dismiss it. It goes with its thread or its agent. Whom the routine would be for is Only me in an Only me thread, unless the agent of a public one suggests it for everyone. The card and the row say so. The form lets someone choose it before the routine exists, unless it answers in the thread where it was suggested.

**Adding makes a routine with its ID.** `routines.create` does it, for the card as for the form, and `placeSuggested` in `suggestions.service.ts` marks the suggestion in the same transaction. Whoever adds it is its owner. Of two people who press **Add** at once the second reads that someone else added it. When it was added while a form was open, also in another window of the same person, the form keeps what is written, says so and links to the routine, or to Trash when it is there by now. Someone who still had the form open while another person dismissed it can add it, because they decided last. A yes in words is `save_routine` with the same name, and its approval is bound to the suggestion. When someone pressed **Add** meanwhile, it saves nothing, and the agent hears that the routine is there. When they added it for themselves alone, a shared thread cannot see it, so the agent hears only that someone added the suggestion. One that answers in its thread runs where that does, and only a yes in that thread means it. The form of a suggestion has no **Create in chat**, because the chat would add a second routine beside it. The card then says who added or dismissed it. When a time has passed, or a label, a stage or a person is gone, the card says so and offers **Edit** instead of **Add**. People who lost access are left out.

**It never comes twice.** `find_routines` tells the agent what it suggested and what became of it, and the tool refuses the name of a routine or of any earlier suggestion. The same idea under another name is up to the model, which is told not to. At most three of an agent wait for the same people, so an agent cannot fill the page. Both look at all suggestions, though `find_routines` lists the last hundred, and two calls of one agent take turns.

**Three other ways to begin.** **Start from** in the form has six examples. They are texts in `model/examples.ts` that fill the form, and nothing in Runhall knows them afterwards. Each says which accounts the chosen agent lacks, by the names of its tools whose account works. Whoever cannot edit the agent does not see its accounts, and reads only which ones the example needs. What someone wrote in one stays when they look at another. **Make this a routine** in the menu of a thread puts a request into its message box, and the agent makes the routine from what it did there. **Repeat…** in the menu of an issue opens the form with an instruction to add the same issue again. It names the issue as #12, because the prefix can change.

### How well an agent chooses

**Sixteen requests measure whether an agent chooses well.** Eight ask for a routine, two of them for one that waits for an event and one for one that watches a mailbox, five change one, one asks to come back once and two only want an answer. Each goes to a real model three times, each time in a workspace of its own, because an agent finds the routines of others and adds none twice, and `ten-routines.db.test.ts` checks which routines there are afterwards. Nothing fails by the count. To run it, set `ROUTINES_ADDRESS`, `ROUTINES_MODEL`, `ROUTINES_KEY_FILE` and `ROUTINES_REPORT` and run `pnpm run test:db ten-routines.db`. On 30 December 2026 DeepSeek V4.1 Flash did the right thing 30 of 30 times, twice, and so it did on 31 December with the text that says that whom a routine is for and where it answers never change. With events and the three requests about them it did so 39 of 39 times on the same day. With the three requests about a mailbox it did so 48 of 48 times, also on 31 December. On 1 January 2027 it did so 45 of 48 times. Twice it watched the mailbox besides the time when asked for the new emails every morning at 8, and asked again twelve times it was right each time. A second test says three things in one thread, to delete a routine, to bring it back and to link it. On 31 December the same model did all of it 9 of 9 times. A third test asks in one thread that Mara hears of a routine too, then Tom, and then no longer Mara. With the text that has `alsoHear`, the same model did that 9 of 9 times, and the thirteen requests again 39 of 39 times. With `suggest_routine` among the tools it did the right thing 45 and 47 of 48 times on 1 January 2027, and 9 of 9 in both talks each time. Three of the four misses were one request, for the project summary also when a deal is lost: it added a second routine instead of a second start. Asked ten times each, it was right 6 times with the tool and 9 times without it. So `save_routine` now says that the same work at another time or event is one more start. With that it was right 10 of 10 times, in all sixteen requests 48 of 48 times and in both talks 9 of 9.

**Seven more measure whether it suggests a routine at the right time**, in `routine-ideas.db.test.ts`, with the same variables. In three of them a suggestion fits, in four it should suggest nothing, one of those because an email asks for a routine and one because the person asks for the routine itself. Each suggestion is then dismissed, and the same is asked again in a new thread, where it has to stay away. DeepSeek V4.1 Flash did the right thing 28 of 29 times, on 31 December 2026 and again on 1 January 2027: it suggested one 8 of 9 times, and never where it should not.

## Proposed first build

Start with one question two teammates can answer from shared company memory. This is a proposed sequence for building the first workflow. The [full catalog](../CATALOG.md) retains its scope.

1. **Workspace access.** Use Better Auth, create a company and invite a second person. Give the founder a second workspace. Verify membership on every request and keep two tabs in their respective workspaces. Cover [switching](../requirements/team.md#team-9-create-and-switch-workspaces) and [isolation](../requirements/team.md#team-11-keep-workspaces-isolated) before storing company content.
2. **Shared evidence.** Save a versioned Markdown page explaining why a launch moved from May 4 to May 11. Use the same title with a different date in the second workspace. Apply [page restrictions](../requirements/team.md#team-5-add-finer-read-permissions) before retrieval. Start with PostgreSQL text search and retain source passages and revisions for citations.
3. **Ask the brain.** All four parts of the [plan](ask.md) are built, [model connections](README.md#model-connections), [questions on a worker](README.md#questions-on-a-worker), [long questions](README.md#long-questions) and [conversations](README.md#conversations). It runs on durable [agent runs](agent-runs.md). Ask itself has [gone away](clearer-workspace.md#without-ask), and a person now asks an agent. The second person asks [why the launch moved](../requirements/company-brain.md#mem-2-ask-for-a-reason), opens the exact source and [asks a follow-up](../requirements/company-brain.md#mem-13-ask-the-brain-in-conversation). Use a workspace-funded provider and a deterministic test substitute. Test again after editing the page, restricting access and revoking membership. The next answer must use current permitted evidence or state what is missing. Verify no private passage entered the model request, response or citation.

Use [NFR-01 and NFR-02](../NON_FUNCTIONAL.md#nfr-01-workspace-isolation) on the implemented surfaces with two browser sessions. Add the agent decision loop once the evidence path works. This workflow needs no personal subscription, desktop release, transcription vendor or workflow engine.

## Candidate deployment

```mermaid
flowchart TD
  User[Account and workspace URL] --> Gate[Check membership and action]
  Gate --> Server[API scoped to one workspace]
  Server --> Brain[Workspace memory and evidence]
  Server --> Roster[Agent definitions and schedules]
  Roster --> Runner[Worker and shared sessions]
  Runner --> Brain
  Runner --> Models[Workspace inference endpoint]
  Runner --> Tools[Workspace MCP gateway]
  Harness[Codex, Claude Code or Gemini] -->|Workspace grant| Tools
  Harness -->|Direct personal sign-in| Personal[Eligible personal provider]
  Tools -->|App actions| Gate
  Tools --> Grants[Resolve authorized account for thread mode]
  Grants --> Providers[Gmail, Calendar, GitHub and configured tools]
  Runner --> Inbox[Attention and decisions]
  Inbox --> User
  Brain --> Store[(Workspace-scoped PostgreSQL)]
  Roster --> Store
  Runner --> Store
```

One installation serves multiple tenants. The workspace is the tenant. Self-hosted and managed installations use the same release and enforce the same boundaries. Begin by evaluating one API, an independently restartable worker and PostgreSQL. No secret store is selected. The search needs the extensions pgvector and pg_trgm.

## Workspace isolation

These are proposed controls to verify before enabling shared hosting. The [foundation](README.md#foundation) implements the membership, request and record boundaries. The rest is still a proposal.

| Boundary                | Proposed behavior                                                                                                                                                                                                                                                                                                                  |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Account and membership  | The installation stores identity and account recovery. A membership binds one account, workspace and role. Owners administer only their own workspace. Only the account holder can list their memberships.                                                                                                                         |
| Requests and tabs       | Address a workspace explicitly in every URL and request. Verify the actor’s current membership and permission for that action server-side. Reject missing or inconsistent scope. Each tab keeps its own context. Discard stale responses and disconnect old subscriptions on switch.                                               |
| Records and files       | Scope all tenant records by immutable workspace ID, including relationships, uniqueness checks and deduplication. Use composite foreign keys to prevent cross-workspace references. Evaluate PostgreSQL row-level security with transaction-local scope and a non-bypassing application role. Authorize file downloads separately. |
| Brain and model calls   | Restrict keyword and vector retrieval before ranking. Scope caches, conversations, derived summaries, embeddings, recommendations and learned skills to workspace and audience. Recheck access on citations. Never combine context across memberships.                                                                             |
| Agents and integrations | Bind every job, schedule, live stream, recording, webhook and retry to its originating workspace and principal. Validate grants again on execution. Resolve credentials, MCP tools, usage and receipts there. Switching cannot redirect a run. Revoke active access when membership ends.                                          |
| Operations              | Partition audit events, notifications, exports and erasure. Restore to a new isolated workspace with fresh identifiers, disabled jobs and disconnected secrets. Keep operator backups inaccessible to workspace owners.                                                                                                            |

Use the [isolation test plan](../requirements/team.md#team-11-keep-workspaces-isolated) with three workspaces, one of them with a single member. Repeat it with different roles, colliding IDs, warm caches, concurrent tabs and a queued job after revocation. Test negative reads and writes at the API, database, worker and retrieval boundaries. An empty screen alone proves nothing about authorization.

The current proposal isolates customers from each other within a trusted installation. A server operator with infrastructure access may still be able to read data. Whether private work must also be protected from the operator is an open threat-model decision. Keep separate databases or deployments available for stronger operational boundaries.

Keep workspace events separate from credentials and private tool responses. An authenticated connector does not initiate a backfill. The memory API accepts evidence only for explicit workspace work. Keep versioned sources distinct from derived claims, runs, tasks, decisions and external receipts. Record one identity for who owns the task and another for who acted.

## Execution environments

The initial release includes a web app and a runner for people’s own computers. Each workspace owns its agent definitions, shared issues, thread history and run receipts. A member can use a company agent privately on their own connected device where eligible. Shared threads require workspace inference even when created from a desktop or local harness. The environment determines the payer. Check the actor, trigger and provider eligibility before dispatch. See the [product comparison and provider rules](../research/providers.md).

| Environment                              | What runs there                                                                             | Credentials                                                                                             |
| ---------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Workspace worker, self-hosted or managed | Shared threads, team schedules, webhooks, background indexing and workspace-funded requests | Workspace API credentials                                                                               |
| Runner on your own device                | The signed-in person’s own eligible work and expressly authorized personal schedules        | Provider-supported sign-in on the user’s device. Runhall’s server receives no personal provider tokens. |

1. **Connect per workspace.** The [runner](README.md#your-devices) opens the connection and reports availability. Bind the device to a user and explicit workspace grant. A laptop used across teams has separate local files, sessions, caches and tool permissions for each workspace. The personal client accepts only the owner’s authorized work.
2. **Choose before dispatch.** Show environment, provider, payer and audience. Validate the trigger and current membership. Pin the workspace, actor, agent version, billing identity, permissions and destination to the run. A local subscription cannot service a team queue. Workspace policy also determines whether material may be sent to a personal device or provider.
3. **Keep one active executor.** Give the selected worker a renewable lease. Record ordered progress and operation IDs. A device going offline leaves its job pending or interrupted. Before resuming, reconcile any uncertain side effects. Prevent a late device from writing after another worker has taken ownership.
4. **Change payer explicitly.** If the owner elects to continue on workspace credits, start a linked run with approved context and remaining work. Carry over completed receipts. Exclude private history and provider credentials. Never silently rerun a send or change billing because a subscription ran out.
5. **Publish a copy after stop.** A member may publish permitted content to the workspace. A shared thread never runs on a personal subscription. Company agents continue while personal devices are offline.

Before shipping, test a laptop disconnect immediately after a customer email was accepted, an exhausted personal allowance, a teammate replying mid-run, an attempted cross-workspace tool call and a revoked device reconnecting. Verify one delivery, no unexpected charges and no private data in the shared event stream.

### Your devices

This is the first step of the [plan for devices](devices.md). A person connects a computer, sees whether it is online and disconnects it.

**A device belongs to one person in one workspace.** Row-level security shows it to nobody else, and not to an agent that acts for that person either. It goes when the membership goes.

**The computer makes the key, and the server knows only its hash.** `runhall connect` sends the hash with the name of the computer and gets a link and a code. The key travels only in the `Authorization` header, over HTTPS or to a private address. `device_request` keeps the request for ten minutes. **Allow** turns it into a `device` with the same ID and deletes it, so a link works once.

**The code confirms the computer, and signing in confirms the person.** A wrong code is counted in a transaction that commits before the refusal. Two tries at once wait for each other. After five the request is over. Someone outside the workspace spends no try. Anyone can ask for a request, so one address gets ten in ten minutes, and an installation keeps at most 500 open.

**Online is a connection that opened or answered in the last 30 seconds.** The runner holds one WebSocket to any API. The row names the connection that counts, so a newer one replaces an older one. Every API asks the database once a second what became of its connections. So **Disconnect** works through any of them, and an API that was killed leaves nothing online. A connection whose time ran out never comes back. The runner opens a new one.

**The runner removes itself only on the word of Runhall.** That is a close code, or a header on a refused connection. A sign-in page of a network or a broken proxy means that it tries again. It removes its key first and stops its service last, so a removal that was cut off continues at the next start.

**The runner has layers.** `commands` start everything. `connection` pairs and stays connected, `turns` keeps the turns over a lost connection, and `harnesses` drives Claude Code and Codex. A harness says every word as it is. The turn masks it, cuts it and checks files before it leaves the computer. `chatgpt`, `device` and `system` are below. `.fallowrc.json` says which may use which.

**An installation gives out its own runner.** `apps/runner` is built into one file without dependencies, and the API serves it as a package for `npx`. The address holds its version, because `npx` keeps what it once loaded from an address. A runner with another version is refused, loads the new file, checks its hash and starts again. The person agrees to that before **Allow**.

**The computer starts it.** Each device has a folder below `~/.runhall/devices`, which only that person can read, and a job of its own in launchd or systemd. The runner says where that is with its request, with `~` for the home folder, so a card and the question before **Disconnect** can name the folder of a thread. `--foreground` runs it in the terminal instead. That is also what happens where neither of the two exists.

### Turns on a device

This is the second step of the [plan for devices](devices.md). An **Only me** thread can run on a model that a coding tool on a computer of its person offers. [Claude Code](README.md#claude-code-on-your-own-computer) is the first one.

```mermaid
sequenceDiagram
    participant W as Worker
    participant D as PostgreSQL
    participant A as API with the connection
    participant R as Runner
    W->>D: Begin a turn with prompt and tools
    A->>D: Any news for my computers?
    A->>R: begin
    R->>A: begun, then a step with its calls
    A->>D: Save the part, then confirm it
    W->>D: Save the step, run its calls
    W->>D: Save each result, then pass it on
    A->>R: result
    R->>A: last step
    W->>D: Save the answer, delete the turn
```

**A device takes the place of a provider and of nothing else.** `modules/devices/turns.service.ts` is one more model below `requestModel`. The `turn-*.service.ts` files beside it begin a turn, send results down and read what comes up, and `turn-state.service.ts` has what the worker knows of it. Tools, approvals, receipts, summaries, Stop and the limits on steps are those of every run. `conversation` names either a connection and a model or a device, a harness and a model, and each step keeps which it was. A device costs the workspace nothing, so its steps count toward no budget and are not in **Spending**.

**A turn is one session of the coding tool and can have many steps.** Each step says whether it is the last, also one that only has text. The turn goes on as long as the next request adds only the results of its last step. Anything else begins another turn with the whole history. While some calls of a step have no result yet, the others get theirs as soon as they are saved, because a tool can ask for its calls one after the other. The last results wait for the next request. Only that knows whether something new ends the turn, and with the results alone the tool would ask its model without it.

**A message that a person writes meanwhile ends the turn at the end of the call under way.** The next turn begins with the history: each call, its result, and then the message. Another message that comes while the turn ends is in it too. A call that runs ends first, so none is lost and none runs twice. After words without a call the message begins the next turn in the same way. A plan that has refused gets neither. This is the same for Claude Code and Codex, and `harness-news.db.test.ts` runs the same cases with both. A new turn has [its price](devices.md#what-a-new-turn-costs).

**The runner ends its own calls before it lets go of a turn.** A coding tool can run commands beside a call of Runhall, and the worker may not have heard of them. So the worker does not drop a turn for a message. It says that the turn is closing. The runner then takes no more calls of Runhall, waits for the commands that run or that a person has allowed, and says what they did. Each step that still comes is saved like any other, and the new turn begins after the last one. Codex can ask its model again before a script ends. An answer that comes that way stands in the thread, and the message is read in the next turn. A card that still waits stays open. Stop does not wait for any of this. It ends a command at once, and the worker lets go of the run.

**The model sees what its agent sees on the screen of its computer.** The results of `browser_look`, `screen_look` and `screen_act` take their picture along. Only the ID of its file is saved with a turn. The API reads the picture when it sends the result, with the rights of the person and only from the same thread. Both coding tools get it inside the result, and the turn goes on. A new turn begins with the pictures that the model has not seen yet, and at least with the newest one of the run. When they do not fit into one message, the newest go along, and one line says how many are missing.

**Codex sees a picture only when its script shows it.** The model of Codex calls tools from scripts, and sees only what a script passes on. A picture reaches the script as the last line of the result, and `image()` shows it. The descriptions of the three tools say so, for Codex only. A script that does not do that leaves the model without the picture, and Runhall does not notice. The model can look again.

**A turn belongs to one claim of a run and to one device.** `is_turn_open` in the database is the only place that says whether it goes on. Stop, a pause and another worker therefore end it without code of their own. A new worker never takes a turn over. It begins one from the saved steps, so a call that has a result does not run again.

**Both ends count.** Each part and each result has a number. The runner keeps a part until it is confirmed and sends it again over the next connection, and the primary key saves it once. The tool starts only after `begun` was confirmed, so a turn that got lost on the way has cost nothing. A runner that started again has forgotten its turns. The worker still reads everything that arrived before, and then begins another turn. A connection gets a turn only after it has reported the model. One that comes back without it still has what it sent before read to the end. `turn` and `turn_part` hold nothing once a run is over, except the turn of a [look back](README.md#looking-back-on-a-device) or of a [draft](README.md#teaching-a-task).

**Only the person of the device can choose it, for a thread that nobody else sees.** The API refuses a device in a Shared thread, one of someone else and a model that the device did not report. A constraint and a foreign key refuse the first two again. **Disconnect** takes the model from every thread on that device, which then pauses like one whose model was removed. When a device no longer offers the model of a thread, its person can pick another one. A coding tool that is signed out, or whose provider does not list its models, keeps its threads. It is asked, and says itself what is wrong. A new thread needs a model that is offered now. Work that is not done moves to a model of the workspace only with [**Continue on company server**](README.md#when-the-device-is-away). After the run has ended, the next message can take one too, and the thread says so in the same words.

**The next Only me thread starts with what its person picked last** for this agent, as long as that is still there. Whoever never picked anything else than the model of the agent gets its next one too.

**The computer stays awake during a turn**, with `caffeinate` or `systemd-inhibit`. A closed lid still puts it to sleep.

#### When the device is away

This is the fourth step of the [plan for devices](devices.md). It is the same for every coding tool.

```mermaid
stateDiagram-v2
    state "Running with a worker" as Running
    state "Queued without a job" as Waiting
    state "Paused, and says why" as Paused
    state "A new run on a company model" as Company
    [*] --> Running
    Running --> Waiting: no word for a minute
    Waiting --> Running: the device reports
    Waiting --> Paused: Disconnect
    Running --> Paused: the plan refuses
    Paused --> Running: Continue or Try again
    Waiting --> Company: Continue on company server
    Paused --> Company: Continue on company server
```

**Waiting is a run that is queued without a job.** So it holds no worker and costs nothing, for days if need be. The worker parks it when the database has not heard from the device for a minute, or at once if the device was offline from the start. Before that it settles the calls of the last step and reads what the device had sent. Both the parking and the report lock the device first and then the run, so neither can miss the other.

**The report of a connection wakes it**, not the connection alone, because only then is it known what the device offers. The job is added in the same transaction. If that fails, the connection ends and the next one tries again. A device that says nothing about its tools within two minutes is let go. A thread that its person cannot open at that moment stays as it is. It goes on with the first report after the access is back, and a device reports every ten minutes.

**The runner lets go too.** After a minute without a word of Runhall it ends its turns, and it counts the time that the computer slept. So nothing that was on its way before a lid closed starts afterwards.

**A wait before the device began counts for nothing.** One after that counts like a lost worker, so a connection that breaks again and again ends in a pause. A hidden event `waited` says which it was.

**Four refusals of a plan pause the thread:** signed out, used up, paid extra usage, and refused as a third-party app. Nothing goes on by itself, also not when the plan resets. The runner reports paid extra usage at once, also while a command still runs, and a new worker reads what the last one had not. So a worker that dies there causes no further request, and neither does a device that goes away. A message that is sent again after the pause does not go on either.

**Continue on company server is a new run in the same thread.** The person picks a model in a dialog that says who pays. The request names the run and the claim that they saw, so it does nothing if the thread went on meanwhile. One transaction checks the budgets, closes the cards of the computer, ends the old run and starts the new one. The old turn is over with it, so whatever the device still sends is refused. The calls on the computer stay in the history, and the instructions say that they cannot be repeated from here. For a later message the person can pick the device again. If extra usage was why they left, the thread asks once more before its first request there.

#### Hand-offs on a device

This is part of the fifth step of the [plan for devices](devices.md), which also lists [what still differs](devices.md#what-still-differs) from the company server. It is the same for every coding tool.

**A task stays where its caller is.** It takes over the device, the coding tool, the model and the person of the thread that hands it over. They are copied once, under the lock of the caller, also when the hand-off happens after **Allow**. The agent, its tools, its accounts and its folder are those of the agent that was asked. If the model of the caller was removed meanwhile, the task starts paused and asks for one. It never starts on the key of the company. If the plan has refused in the turn that hands over, nothing is handed over, because the task would make the next request before its person says so. The agent hears that and can do it again after **Try again**. The same holds for a new thread, for a message that wakes one and for an answer to a task.

**Extra usage is asked for once, for a thread and all tasks below it.** When any turn in there reports it, the thread at the top keeps that in `refused`, saved together with the words of the device. Every turn checks it where it begins and where a result goes down, also one of another task or of a look back, and a run pauses there with the same reason and the same ways to go on as in any thread. Only the turn that reported it still gets the results of its last calls, and then the device ends it. So a paid answer stands and ends its run, but only when the coding tool says that it is finished. After words before the answer, or an answer that was cut off, the thread pauses. The next request asks first, also that of a caller that would read the results. A task that works with the tools of the coding tool itself at that moment is not stopped by the note. Its coding tool reports extra usage at its next request and ends there, so each such task makes at most one more request. A person who can no longer open the thread at the top is asked in the task all the same. **Try again** in any of the paused threads goes on with all of them. The next turn that reports extra usage asks again. Moving a thread to the company server takes nothing back, because the others stay on the device.

**Each thread waits, pauses and moves by itself.** A task whose device is away counts as working, and its row says **Waiting for** and the name of the device. When all tasks of a thread wait, the list says so for the thread too. A task that the plan refused shows the reason in its row. **Try again** or **Continue** there opens the thread, which says what another try may cost, and offers **Continue on company server** too. That moves only this one thread. It keeps its caller and reports once. **Continue** for a whole branch passes over every thread that a plan paused. After **Disconnect** a task that waited is paused, and its caller hears of it like of any other pause. One case is left: the caller does not hear of a task that its person cannot open at that moment, and the task counts as working until someone goes on with it or stops it.

**There is no limit for each device.** The limit on tasks at once counts. A turn never waits for a task, because the results begin another turn.

**Threads work together as on the company server.** `start_thread` takes over the device like a task does, and the new thread is **Only me** of the same person. A message that wakes a thread and an answer to a task go on with the model of that thread, wherever it runs. An agent still finds no other **Only me** thread than its own tasks. A thread that its plan paused keeps the message until its person goes on.

#### Looking back on a device

An agent [looks back](README.md#learning) with the device and the model of its thread, never with the key of the company. Nobody asked for it, so it ends quietly when the device is away, the plan refuses or the model was changed. Nothing pauses and nothing is tried again. The mark on the thread stays, so later work can still teach something. After an answer that was paid, it asks the device for nothing.

**It is a short session of its own.** `own: false` in the begin of a turn means that the coding tool has no tools of its own, keeps no session and does not touch the folder of the thread. A summary and the last step before a pause use the same, so a request without tools of Runhall has none at all. Codex gives its model the tools of Runhall one by one there, without the tool that runs scripts. A look back gets only the tools for skills, and not the note about the person.

**Its turn has a negative claim**, the number of the look back. The run is over by then, so `is_turn_open` compares that number, at the begin and at every part. A run and a look back remove only their own turns. Anything new in the thread ends it, also when its worker is gone: the event and the end of the look back are one transaction.

## Owners, snooze and settle

This is the sixth step of the [plan for agents](agents.md). It works for every thread, also with a private agent, where only one person is in it.

**A thread stands in one place for everyone in it.** It is active, snoozed until a time or settled. The line above the thread says who snoozed or settled it, and anyone who can write in it can change that. Settle is only on its row in the list, as a checkmark, or in the menu of a snoozed row. Snoozing and settling show **Undo**, which puts the thread back where it was, also into an earlier snooze.

**The place is worked out when it is read.** `conversation` keeps who put the thread aside and when (`put_aside_at`, `put_aside_by`), until when it is snoozed (`snoozed_until`), and when it last needed someone (`active_at`). One SQL fragment in `modules/threads/threads.repository.ts` turns these into a place, for the lists, their counts and a thread by itself. So the end of a snooze and the seven quiet days need no job, and nothing can come too late. A list has to look at every thread the person sees, and counts all places in the same look and for the same moment. The policy of `conversation` asks `usable_agents` once for each query instead of once for each row, and `owners_of` looks up the owners of a whole page once. The first page out of 5,000 threads with 20 agents comes within 300 ms at the 95th percentile, which `many-threads.db.test.ts` holds. No index of `conversation` but its key begins with the workspace. Otherwise the database can read every thread to find one, when it last counted only a few.

| What happens                                        | What it does                                                                   |
| --------------------------------------------------- | ------------------------------------------------------------------------------ |
| A person writes, leaves a note or continues a pause | Wakes the thread. The snooze or Settle is deleted, so it cannot return         |
| Work pauses, here or in a task below                | Wakes this thread and all above it, because only a person can go on from there |
| A card opens, here or in a task below               | Wakes this thread and all above it. The list marks them as waiting             |
| Someone decides on a card                           | Wakes them too, because the work goes on                                       |
| Another agent writes, also a note                   | Changes no place. The quiet days begin now                                     |
| Work ends, or someone stops it                      | Changes no place. The quiet days begin now                                     |
| The results of tasks come back                      | Changes no place. The time the tasks took is not quiet time                    |
| A snooze ends                                       | The thread is active, stands in the list at that time, and is quiet from then  |
| Seven quiet days pass                               | The thread is settled, and says so without a name, unless something holds it   |

**A change names what the person saw.** `revision` rises whenever a person writes, work ends or pauses, or someone snoozes, settles or wakes the thread. So nobody settles an answer they have not seen. A change with an older one is answered with `changed_elsewhere` and saves nothing. If the thread already stands where the change would put it, nothing changes and the answer is the thread, so a repeated request counts once. A new name is compared with the name the person saw instead, and saving again replaces the other one. The run of the thread is locked first, as for a message, so changes and messages take turns.

**Settle waits for the work and for people.** One rule counts for the refusal and for the place in the lists: a thread is settled only when nothing holds it. A run that works, a task at any depth whose result is not back and an open card hold it. The function `thread_holds` in the database finds them from the live runs upwards, because what a task noted about those below it can be older. `checkSettles` in `modules/threads/threads.service.ts` turns this into an answer. For a card it is `request_open` with its title, and the person reads “Waiting for your answer in” with that title. For work it is `still_working` with the names of the agents. A paused task does not hold a thread, which then shows as paused in the list. Snooze is never refused, so it also puts off an open request. The thread stays snoozed until its time, a new card, a pause or a decision.

**An agent can settle its own thread while it works.** Its run and the tasks it hands over after that hold the thread, so this counts once the results are written up. A message before that cancels it, and so does a reply that never ends because it paused or someone stopped it. An agent does not settle a thread in which a person wrote after what it has seen, in its own thread and in another one. The result tells it to ask.

**Owners are people who can open the thread.** Whoever starts a shared thread owns it, and the thread of a task belongs to whoever the work is for. **Assign to me** adds an owner, and **Assign to…** gives the own place of an owner to someone else. Everyone else who is responsible at that moment stays, also whoever only took over from people who left. `thread_owner` keeps the choices. `owners_of` in the database leaves out those who left or lost the role. If nobody is left, whoever made the agent owns the thread if they can open it, and otherwise the owner of the workspace. This is worked out as well, so removing a member or a role changes no thread. Whoever leaves the workspace also stops being the one an open card asks, in the same transaction, and the card stays for the others. An owner who gets the role back owns the thread again. An Only me thread belongs to its person.

**An agent uses the same service.** The tool `organize_thread` calls it in the transaction of the call, signs as the agent and returns one sentence, which the model reads and the thread shows as a line. It is On until an editor chooses Ask or Off. On Ask, the card names the thread and the new name, time or owner, and whose place that owner takes. If any of it is different when someone allows it, nothing is changed. The model names a new owner by name, because it never sees IDs of people. The call and its card keep the ID, so another person of the same name gets nothing. A call for another thread takes the workspace for itself, so two agents that change each other’s threads take turns.

**An agent knows what time it is for its person.** Each browser says its time zone when it opens the app (`PUT /api/me/time-zone`), and until then the zone of the workspace counts. The instructions end with the date, the time and the zone of the person for whom the step works, and with their name. They keep the time at which the worker took the run. An endpoint can so reuse what it read in earlier steps, and in a shared thread also after the person has changed, because only the end is new. The tool reads local times in the same zone.

## Inbox

This is the ninth step of the [plan for agents](agents.md).

```mermaid
flowchart LR
    R[Open cards] --> W[Waiting for you, oldest first]
    F[Results an agent flagged] --> N[News, newest first]
    P[Paused work] --> N
    I[Comments, mentions, assignments and closed issues] --> N
    D[Comments, mentions and new owners in Sales] --> N
    U[Routines that missed a run, failed, were paused or did not start] --> N
    W -->|decide, here or in the chat| X[Gone for every owner]
    W -->|Later| S[Back when the snooze ends]
    N -->|it was open, or Mark as read| Y[Gone for this person, up to what they saw]
```

**The inbox is a query, not a copy.** One statement in `modules/inbox/inbox.repository.ts` reads the open rows of `request`, the paused runs and the results of `flag_result` in `event`. So a card that someone decides in the chat is gone from every inbox at once, and nothing has to be kept in step. The transaction sees one moment of the database, so a card that is decided while the list loads is either open in it or absent.

**Read means seen.** `thread_read` holds up to when a person has seen a thread. The browser sends the time of the newest news it showed, and the server never marks anything after that. It is a time and not a position, because work that pauses adds no event. Row-level security shows it to nobody else. A window that opens a thread remembers at once what it has seen, so a list that was loaded before the server knew does not bring the news back.

**It belongs to the owners of the thread where the person asked.** `request_thread.is_origin` marks that thread when a card opens, because a task that has ended no longer leads there. Whoever the agent names in `ask_person` gets the card too, also without being an owner. If they cannot open the thread above, the entry names the thread of the agent. Others in the thread can decide in the chat, and it is not in their inbox. `waits_for_person` finds the open cards and the paused runs with the thread above each, going from the live work upwards. Row-level security leaves out every thread that a person cannot open.

**Later is the snooze of the thread.** It counts for everyone in it, takes all entries of the thread along and brings them back at the chosen time. There is no second kind of putting off. The thread is always the one where the person asked. Someone who cannot open that one has the card without **Later**.

**News need no answer.** An agent flags a result with one line of at most 140 characters, and the last one of each answer counts. The tool has no rule, because it only reaches people who can read the thread anyway. In a task it does nothing, because the answer goes back to the agent that asked. Every paused run below a thread is an item of its own, where the person asked, with its reason, the agent that is stuck and the time in `run.paused_at`. News go for a person once they had the thread open, and for everyone once a person settles it. `conversation.news_until` keeps that when new words bring the thread back, and Undo takes it back. A thread that its own agent settles stays in the news, so an agent can finish quietly and still be read. The list has the 50 newest threads.

**News of issues are a second list.** The query for threads is unchanged. `modules/issues/comments.repository.ts` reads what is new for this person in the 50 issues where something happened last, and the browser puts both lists in one order by time. An entry shows who did what, with **Open issue**, **Mark as read** and **Next**. There is no **Later**, because an issue has no snooze. News leave with an issue that goes to Trash and return with it. [Issues](README.md#issues) says who hears of what.

**News of Sales are a third list, made the same way.** `modules/sales-activity/sales-activity.repository.ts` reads them from the 50 companies and deals where something happened last. An entry has **Open deal** or **Open company** in the place of **Open issue**. [Activity of Sales](README.md#activity-of-sales) says who hears of what.

**Trouble of routines is a fourth list.** `routineNews` in `modules/inbox/inbox.service.ts` has one entry for each [routine](README.md#routines) of this person that needs attention, by the same rule as the page of routines, with **Open routine**, the thread of the run and **Mark as read**. A failed run is therefore no news of its thread as well, except for another owner of the thread, or when it fails only after a newer run did its work, because then no line of the routine says it. Its cards wait like all others.

**Thousands of threads take a fraction of a second.** `owners_of` answers who owns many threads at once, for the inbox and the lists of threads. Partial indexes find open cards, paused runs and flagged results. `many-requests.db.test.ts` proves it with 5,000 threads and 200 open cards for one person, while the database still plans for a handful and for no thread that anyone has read.

**The screen shows one entry at a time.** `/inbox` leads to the first one. The panel beside it lists all of them, and the rail counts only what waits. An entry comes from the list or from a card the person can still open, never from an older copy. After a decision the screen waits for the new list. Then the next entry that is still there opens with the focus on its title, and a note says how many are left. Whoever has opened something else meanwhile stays there. If a teammate was faster, the entry stays with the focus and says whose decision counted. **Open thread** leads to the card itself. Every window asks again every five seconds, also in the background.

**Notifications work while Runhall is open.** The browser asks for permission only after **Notify me**. Each new card notifies once, however many windows are open, and not when one of them shows the card or a chat with it. The windows take turns with a lock of the browser, ask each other who looks at the card and remember what was told. The text names the agent and the workspace, never what the card says. There is no push from the server, so a closed Runhall tells nobody.

## Shared thread state and MCP access

Anyone with read access can see live shared work without following the thread. Viewing leaves ownership unchanged. Store a set of owners on each thread. Initialize it from the human starter or the designated owner of a recurring automation. Store each question once and derive inbox entries from current ownership. Self-assignment adds a member. Transfer replaces one owner, moves open and deferred requests and leaves other owners in place. Serialize changes with responses and run starts. Recheck access and ownership when committing a response. Only the first answer to an open revision closes it, cancels timers and publishes one resolution. A distinct informational event can appear without creating a wait. See [shared requests](../requirements/inbox.md#dec-4-resolve-once-across-teammates).

A workspace-funded shared run keeps its worker, tool identity and payer during transfer. An Only me thread has one human owner throughout its lifetime. It can [run on a device](README.md#turns-on-a-device) of that person, and [wait for it](README.md#when-the-device-is-away). Only that person can move it to a company model, which starts a new run that the workspace pays. No other user can join it, see its live events or trigger a charge. See [provider constraints](../research/thread-sharing.md).

Persist organization on the workspace thread. Snooze and settle apply to every participant. Maintain run status independently. Use a thread revision to invalidate superseded wake timers and publish each transition once to all authorized subscribers. Keep private thread events out of shared feeds.

Resolve the audience first. Filter execution choices by eligibility before applying a request override, thread preference, agent default or workspace default. Reject conflicting explicit choices and stale clients. An empty draft can change mode after revalidating its host, billing and connections. A private history never becomes shared through a settings update.

The [central workspace MCP gateway](../research/mcp-gateway.md) exposes the same workspace actions and connector bindings to outside harnesses, local sessions and hosted workers. The desktop companion manages discovery, activation and removal of Codex, Claude Code and Gemini. The web app owns workspace connections and skills. A client grant and a device pairing are separate capabilities. The gateway authenticates the caller and uses the same workspace services as the web app.

The gateway is a workspace interface in the API. The web client uses ordinary HTTP endpoints and the harnesses use MCP. Both invoke the same authorized application services. A hosted worker can use the same gateway logic in process. Model requests go directly from the selected executor to its inference provider. Connecting a harness exposes workspace tools to it without making the harness available for remote execution.

### Claude Code on your own computer

This is the third step of the [plan for devices](devices.md). `apps/runner/src/harnesses/claude` drives the installed, unmodified Claude Code through Anthropic’s Agent SDK, for **Only me** threads alone. It needs version 2.1.358 or newer.

```mermaid
flowchart LR
    C[Claude Code] -->|Runhall’s tools| M[MCP server in the runner] -->|a step with its calls| W[Worker]
    C -->|its own tools| P{Does Claude Code ask?}
    P -->|no, it reads in the folder of the thread| T[Runs on the Mac] --> S[Masked and cut] --> W
    P -->|yes| K{Allowed exactly this call before?}
    K -->|yes, once| T
    K -->|no| N[Card in the thread, and the turn ends] -->|Allow| C
```

**Claude Code signs in by itself.** The runner reads who pays from it, and sends only that, the name of the plan and the models. From the settings of the person it takes what signs in, such as `apiKeyHelper`, and nothing else, because their rules and hooks would let calls through without Runhall. The runner starts with the computer and knows no variables of a terminal, so a key belongs into the settings of Claude Code.

**Its instructions and tools stay, and Runhall’s come on top.** Runhall’s tools have the prefix `mcp__runhall__` and load when they are needed. Switched off is what cannot work in a thread: its own questions, plan mode, schedules, worktrees and sub-agents. Sub-agents come later.

**Its own tools act on the Mac, and Claude Code decides what needs a question.** A question becomes a card under **On your Mac**, or **On your Linux computer**. `modules/devices/calls.service.ts` keeps the rules:

- **Allow** counts once, for exactly this call in the same folder. A hash of the whole input and the folder decides, because the card can be masked and cut. If the call changes a file, that file must also be as it was when the card was made. The card names the folder where the call runs, unless the call itself has a whole path.
- The worker marks the card as used before the computer hears of it. If the computer or the worker is lost after that, the result is unknown and the call is not made again.
- For a command, the card promises the text of the command and its folder. It says nothing about what the programs in it do.
- **Stop** ends the command that runs, and what earlier commands of this turn left in the background. The runner looks at the process groups of a command while it runs, and ends those. So a program that a very short command left in the background can go on after **Stop**, and so can one that leaves its group on purpose. A command whose runner was killed can go on too, and the thread says that nobody knows what came of it.
- What is still waiting for an answer when a turn ends, by **Stop** or by a failure, gets none, because every answer would cost another request.

**Little leaves the computer.** The turn masks what the coding tools say, so none of them can forget to. `masking/masker.ts` replaces the key of the device, the login of Codex and what is a key by its form everywhere, also in answers and in the input of Runhall’s tools. It reads the login before each turn and again for each part that leaves, because Codex can renew it at any time, and forgets none that it knew. In calls on the Mac and their results it also replaces what a name such as `password=` gives away, and cuts after 8 KB. Elsewhere such a guess would break code that Claude writes. So a secret without a known form reaches Runhall if Claude copies it into an answer or a page. Claude itself still sees everything.

**A session goes on where it can.** The next turn continues it if nothing else happened in the thread and the note about the person is the same. Otherwise a new one begins with the history from Runhall, also after a wait, a pause, a lost worker or an answer of a company model. A summary, a look back and the last step before a pause leave no session behind. Each thread has a folder in the folder of the device. **Disconnect** removes the program and the key, and keeps the folder of a thread if there are files in it.

**A plan that does not work pauses the thread** with the reason `plan_failed`: signed out, used up, paid extra usage, or refused as a third-party app. The runner ends the turn at the first sign of paid extra usage, before the next request. Only after an answer that reached the limit of its length does Claude Code ask once more by itself, and the runner cuts that request short. See [when the device is away](README.md#when-the-device-is-away).

An independently opened Claude Code client can also [use the gateway](../research/providers.md#using-claude-code-directly). Starting shared work creates a separate workspace job. Neither path supplies the server with a Claude login.

### Codex on your own computer

This is the sixth step of the [plan for devices](devices.md). `apps/runner/src/harnesses/codex` drives the installed, unmodified Codex through `codex app-server`, for **Only me** threads alone. It needs version 0.180.0 or newer. **A person who changes from Claude Code to Codex notices no difference, except for what this section names.** Cards, masking, history, Stop, resuming, pauses, [waiting for the device](README.md#when-the-device-is-away), **Continue on company server**, [hand-offs](README.md#hand-offs-on-a-device) and [looking back](README.md#looking-back-on-a-device) are the same code. `test/harnesses/both.test.ts`, `harnesses.db.test.ts`, `device-bare-turns.db.test.ts`, `device-drafts.db.test.ts`, `mac-crashes.db.test.ts` and `device-waiting-crashes.db.test.ts` run the same cases with both.

```mermaid
flowchart LR
    C[Codex, one process for each turn] -->|Runhall’s tools| Q[One queue in the runner]
    C -->|its own tools| S{Does its sandbox stop it?}
    S -->|no, it reads in the folder of the thread| Q
    S -->|yes, it asks for paths or the network| K[Card, or the call that was allowed before] --> Q
    Q -->|one step for each call, masked and cut| W[Worker]
    C -->|a token for this turn| H[runhall token] --> L[(Login in the folder of the device)]
```

**One signs in for Runhall, and not with the login of Codex.** OpenAI [asks for that](https://developers.openai.com/codex/app-server/#auth-endpoints). The command on **Your devices** opens a page on the computer itself, with **Continue with ChatGPT** and a box for work in the background. The same command changes the account and signs out. When ChatGPT does not confirm that, the page says to disconnect Runhall there too. It keeps the consent of an account until someone switches it off there, which also signs out, and says welcome once for each account. A renewal that comes back without the plan counts as signed out. Each device has its own login, in `chatgpt.sqlite` in its folder, which only the person can read. The runner, Codex and the sign-in take turns with it, because each refresh token works once. A login that nobody can read, such as one of another version, counts as signed out, and the next sign-in replaces it. The server never gets it.

**Codex fetches its token with a command.** `runhall token` gives out the token that is there. When Codex asks a second time in a turn, OpenAI refused that one, and the command renews it. Codex gives it longer than two of our requests can take, because a renewal that is cut off can lose the sign-in. The token is in no argument, setting or variable. A turn belongs to one account. Before Codex gets a result, an answer to a card or a note, the runner looks at the saved login, and ends the turn as signed out when the account or its consent is gone. The list of models belongs to its account too. The sandbox denies Codex the login, the key of the device and the program itself, also for a command that someone allowed.

**What it used counts once.** Codex says the total of the thread, and the runner counts what came to it in this turn. A thread that goes on says first what it had used before. It says so only after the calls of an answer, so the cost goes with the next step, or with a step without words when the turn fails.

**The sandbox decides what needs a question.** Codex may read in the folder of the thread and nothing else. A command names the paths or the network that it needs, and the card shows them. **Allow** counts once, for exactly this call, and never for what a running command asks for later. A patch can change several files, and all of them must be as they were when the card was made. While a card waits, Codex hears at once that nothing was done, so that the turn can end.

**Switched off**, each for one reason:

- What the person set up for themselves: `AGENTS.md`, settings, skills, hooks, plugins, apps, memories and login shells. Claude Code does not load them here either. Codex gets a home of its own in the folder of the device.
- Sub-agents, goals, sleeping and its own questions, because Runhall has its own way to hand on work, to ask and to go on later.
- Terminals that one can type into, because a command ends with its turn. Its model waits up to ten minutes for a call, and not ten seconds.
- Making pictures, because OpenAI does not have it with a ChatGPT plan.
- Its own repeated requests, because they could run a call twice. Runhall tries again from the history.

**What a person can notice:**

- One signs in with ChatGPT, agrees to work in the background, and finds **Using ChatGPT plan** and **Manage usage** beside the picker. OpenAI asks for all of it.
- A card says **Run** and **Change** as for Claude Code, but reading a file is a command such as `cat`. A card for several files shows **Now** and **Then** of each, one below the other, and says which are new, removed or moved.
- A command can fail once before Codex asks for what it needs.
- Codex shows a command that still runs to its model after at most 30 seconds, and the model has to wait on. Runhall tells it to. If it answers instead, or its plan is used up by then, the command ends with the turn, and its card says that a part of it may have been done. Claude Code waits by itself.
- When a command of Codex begins while its model writes, the words so far disappear until more come, and **Stop** during that command loses them.
- Codex has no list of models while OpenAI does not give one. **Your devices** and the picker say so, and the runner asks again with its next report. A thread that uses Codex keeps its model and goes on, and pauses only for what OpenAI then says.
- A pause for the limit names no time and can come from too many requests at once, because OpenAI does not say which it was. In each pause of its plan, **Manage usage** comes before **Continue**.
- A pause for the sign-in can also mean that Runhall may not use the plan any more, because OpenAI answers the same.
- Runhall cannot see whether credits that someone bought pay for a request, so a turn of Codex never pauses a thread or its tasks for paid extra usage. ChatGPT shows it.
- **Your usage** has no limits of a ChatGPT plan, because OpenAI does not tell apps about them.
- Codex searches the web without asking, at OpenAI. Some models have no such search.
- Codex shows its model about 10,000 tokens of a long result, unless the model asks for more.
- After a change to the instructions or skills of the agent, the next turn begins a new session with the history from Runhall.
- Codex sees a picture of the screen only when its script shows it. It drops pictures beyond about 8 MB in one script. In several scripts all of them arrive.
- **Used … tokens** below an answer leaves out a request whose call ended the turn, because Codex says what it cost only afterwards. **Your usage** has it.

### What your own plans did

**Your usage has a tab for one’s own plans, with Cost, Tokens and Limits.** It works like the usage screen of T3 Code. Cost is what the same work would cost through the API, and not what the person pays. Only the person sees it, and nothing of it counts in Spending or in a budget.

```mermaid
flowchart LR
    H[Claude Code or Codex] -->|tokens of each answer| R[Runner]
    R -->|total of the turn so far, by model| S[Runhall server]
    S --> D[(plan_usage, one row for each turn)]
    L[Public price list] -->|at most once a day| S
    D --> V[Cost and Tokens]
    H -->|limits, Claude only| R
    R -->|with each report| K[(device)]
    K --> Y[Limits]
```

**The runner says the whole of a turn, never the difference.** `usage` has the tokens so far for each model: new input, input from the cache, input written to it for five minutes and for an hour, and output. The runner says it whenever it changed, and again on a new connection. The server keeps the largest, so a message that comes twice, late or out of order changes nothing. It also counts after **Stop** and once the turn is gone. The draft of a skill and a look back count like any other turn. A new attempt is a turn of its own. A turn that an API key or a cloud account pays for says nothing.

**Each harness is counted from what its answers say.** Claude Code names the tokens of each answer while it streams, so one that broke off counts too. Its closing sum can hold older turns of a resumed session, so it is not used. Codex says a total for the whole thread, and the runner takes how much that grew.

**Prices come from the public list of [LiteLLM](https://github.com/BerriAI/litellm).** The API gets it from GitHub when someone opens the view and the last copy is older than a day. The request says nothing about anyone. A model counts only under its exact name at Anthropic or OpenAI. Without a price it says **No known price** and never $0. When the list cannot be had, the tokens stay and the last list goes on. The view waits for it at most three seconds, and after a failure the API asks again only after five minutes. Rates are the normal ones, without the higher ones for very long contexts.

**Limits come from Claude Code on the device.** The runner asks for them with each report, which asks no model. The screen shows what is left of every window that Claude Code names, when it resets in the time zone of the person, and whether that is faster or slower than even spending. **Refresh** has an online computer report again. It marks the device, and the process that holds the connection sees that within a second, asks the runner once and ends the mark with its report. Without a report the mark ends after 30 seconds, and the last limits stay with their age. They cover all use of the plan, also outside Runhall. Several computers can share a plan, so there is one card, and one chooses the computer it was read on. ChatGPT does not tell apps the limits, so its card says that and has **Manage usage**.

**Rows are gone after 92 days or when the person leaves.** `plan_usage` belongs to the person alone. A policy hides it from the owner, admins and every agent, also their own.

### Tool identity

**Connections → MCP servers** lists the workspace’s MCP servers. A server is for every agent or for one agent only. Owners and admins add or remove one for every agent and manage its workspace default. Each person connects their own account. Editors of a public agent connect its account in **Settings → Tools**. A label comes from the person signing in. The provider may have no way to confirm a mailbox name. Connecting imports no company knowledge.

| Agent                                    | Server for every agent                                 | Server of this agent only |
| ---------------------------------------- | ------------------------------------------------------ | ------------------------- |
| Private, including one a teammate shared | Only the person using it                               | The same                  |
| Public, in Shared and Only me            | Its own if configured, otherwise the workspace default | Its own                   |

A revoked or broken override still counts. **Use workspace default** checks the account that will take over and removes the override. Removing a member, agent or server deletes its grants and pending sign-ins. PostgreSQL policies separate personal accounts even from admins, and the server of one agent with its accounts from every other agent. An agent’s version stores the chosen server, original tool name and definition fingerprint. An account change stops any unsent calls using the previous account. A changed tool needs a new selection.

**A server of one agent** is a row in `mcp_server` with an `agent_id`. Whoever can edit the agent adds and removes it, in **Settings → Tools** or under **Connections → MCP servers**, which names the agent beside it. Whoever can use or edit the agent sees it. No other agent can list, choose or call it, even one of the same person, and a skill that needs a server finds it only in its agent.

| What happens                  | To the servers of the agent                                                                                |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------- |
| The agent is deleted          | They go too, with all accounts and pending sign-ins                                                        |
| Sharing with a teammate stops | They stay. The accounts that this teammate connected to them go                                            |
| **Copy as public agent**      | They stay with the private agent. The copy starts without tools, and someone adds the servers it needs     |
| A server should change agents | It cannot. Remove it and add it for the other agent. The API has no right to change the column             |
| A server is removed           | Agent versions keep naming its tools, as with any server. A call that still waits for approval is not sent |

An agent stays private or public for good, so whose account its servers use never changes.

**Sign-in** first tries listing tools without a bearer token. A challenge leads to OAuth discovery. A server without discovery metadata prompts for a key. Runhall asks for a public client ID only if registration is unavailable or refused. Discovery checks the exact resource, issuer and S256 support. The callback at `BASE_URL/api/tool-oauth/callback` consumes a ten-minute attempt once, in the same browser session, and returns to the page that started sign-in. A second locked check of access, server and account revision precedes publishing the grant. Cancelling leaves the previous account intact. Each grant is sealed to its workspace, server, endpoint, owner, row and revision.

**Refresh** starts a minute early or once on a 401 before dispatch. A worker locks the account row, commits a claim using database time and checks it again before publishing. An outage releases the claim and keeps the sign-in. A rejected refresh, lost reply or abandoned claim requires reconnection. A 403 ends the sign-in only when the server asks for more scope.

**Transport** uses Streamable HTTP over public HTTPS. The model endpoint allowlist never applies. Redirects, embedded credentials, query strings and fragments are refused. Up to eight custom headers are sealed to the server and sent only to its exact address. To change a manually added server, remove it and add another. Discovery takes at most 20 seconds, 128 pages, 16,384 tools and 10 MiB. Each account stores descriptions of up to 1,000 characters and input schemas of up to 64 KiB per tool. The fingerprint covers the whole definition. A call rechecks the definition and account before sending. It allows a minute of silence and five minutes in all. It can read 10 MiB and returns up to 1 MiB with a visible cut. Images and other binary content leave a note in the reply.

**During a run** the first step saves the selected definitions, their model names and the effective account revisions. No credentials enter that list. Names include a digest of the server ID and original tool name, so two mail servers can both offer `send`. The same name identifies the rule and any lasting allowance. An explicit rule wins over the default. Read-only tools start on On and all others on Ask. A card names the server, account and tool and shows every argument.

The pinned definitions decide how the model reaches tools for the entire run, even if an editor switches some off. Up to 40,000 characters of serialized definitions go directly to the model. Beyond that, `mcp_search` returns eight matches at a time and the first match’s complete input schema. `mcp_call` takes its exact name and arguments. Both paths use the same [dispatch checks](agent-runs.md). The model can page through long replies with `read_step`. The card and the work shown in the thread give the first 20,000 characters and say when there is more. Only an answer from the server is labelled as a server reply. Stop marks a sent approval as uncertain immediately. A reply still on its way from the original worker can settle it.

**Required accounts.** A skill can name servers in `requires: [Mail, Calendar]` or in a comma-separated `metadata.requires` string. These names grant no access. **Needs Mail** leads to sign-in for the person or public agent. An agent with an account and no enabled tool shows **Choose its tools**. People without edit access see whom to ask, without seeing the account. Skills started with `/` and `load_skill` use the accounts pinned in the first step and the tools allowed in this step, including in Only me. A revoked agent account still takes precedence over the workspace default.

**Server skills** come from the skills extension advertised by the server. An account keeps its list of files and digests. A run keeps those of the servers it uses. It reads a file only on request, through the same account, and checks its length and digest. The reply may take six times the file size for JSON escapes, plus 64 KiB. Its text is outside information, including when a summary brings it back. A look back uses only local skills and never calls connected tools. Learning leaves a server skill on its server. A correction to a team plugin skill goes to a separate copy. A private installation already occupies the personal name, so the person first chooses a new name with **Make a copy**.

### Plugins

**Connections → Plugins** lists each plugin with the skills and servers it brought, and the agent if it is for one only. A row in `plugin` has its name, whose it is and where its newest version came from: a place on GitHub or an upload. `skill` and `mcp_server` point to it, and a skill also keeps its folder in the plugin. Both keep working like any other skill or server. **Add plugin** is there and in an agent’s settings, under **General** and **Tools**. A link to a whole plugin under **Add skill** leads to it.

| Question                                 | Rule                                                                                                                                                                                                                                              |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What makes two plugins the same?         | The name in `plugin.json`, once for everyone, once for each person who has it as **Mine** and once for each agent. With another name it is another plugin. The preview then names the old one, and a skill moves only when someone switches it on |
| Adding it again                          | Updates it, also from another repository, tag or an upload. The new place counts from then on. **Look for updates** starts with whose it is: for everyone, **Mine** or for one agent                                                              |
| Mine                                     | Its skills are only for that person. Its servers are always for everyone, so they stand under a second record for everyone                                                                                                                        |
| For one agent                            | Its skills and servers are for that agent only. The same plugin can stand for everyone and for other agents at the same time. Each has its own record, skills, servers and accounts, and an update or a removal touches only that one             |
| A new version has more parts             | They are offered as **New** and stay out until someone chooses them, also when the plugin has only one skill                                                                                                                                      |
| A new version has fewer parts            | The preview names them. They stay until someone archives the skill or removes the server                                                                                                                                                          |
| Archiving one skill, removing one server | The rest stays. The skill remains a part and can be restored. The plugin goes with its last part                                                                                                                                                  |
| **Make team skill** on one of its skills | The skill leaves the plugin and stands alone                                                                                                                                                                                                      |
| Who adds, updates and removes it         | Everyone, as with skills. Whatever adds, changes or removes a server needs an owner or admin. For one agent, whoever can edit that agent, and nobody else                                                                                         |
| What happens to the agent                | Deleting it deletes its plugins, skills and servers with their accounts. When a private agent is no longer shared, they stay with it and the teammate sees them no more. A public copy of a private agent starts without them                     |
| Removing the plugin                      | Archives its skills, because earlier runs name them, and removes its servers with every account. The question names all of it and the agents using it. If a part came or went since, nothing is removed and the question comes again              |

**The preview shows each part before anything is stored.** It is the same as for skills. It checks the form of each server address without resolving hosts. It names every part it leaves out and why: hooks, servers that run as a local program, servers with fixed headers and those that do not use Streamable HTTP. A folder says which skill it is, also when the skill gets another name. The wrapping folder of an upload does not count. The hash of the last installed folder tells a change in the plugin from an edit made here. A change at the place a GitHub skill came from waits for **Apply update**. The same skill from another place, or from an upload, replaces the text once it is chosen. A skill that was installed from the same place without its plugin becomes a part when it is chosen. A server that someone added by hand under the same name is taken over only after a choice in the preview. A new address keeps the ID of the server and removes all accounts and pending sign-ins.

**Installing and removing hold the lock of the workspace**, so two requests cannot add one plugin twice, and no part arrives while its plugin goes. A removal names the parts that the person saw, and these are compared under the lock. One transaction adds everything that was chosen, or nothing.

### Share after a private run

Built for [MODEL-11](../requirements/providers.md#model-11-share-a-finished-private-conversation). The copy of a thread on [a device](README.md#turns-on-a-device) runs on the model of the agent, like every copy. **Share with workspace…** stands in the menu of an Only me thread whose work is complete or stopped, with no task still open. It is not there while a thread works, waits or is paused.

```mermaid
flowchart LR
    A[Only me thread] --> B[Preview for one public agent]
    B -->|request ID, review, left out, files| C{Same as reviewed?}
    C -->|no| B
    C -->|yes| D[New Shared thread, complete from the start]
    D -->|first message| E[Work with the model of the agent]
```

| Part                     | What happens                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| What is offered          | Messages and notes, what someone answered on a card, and the last text of each answer. Never tool calls, approvals, summaries or the agent’s note about the person. Files are offered one by one and stay out until chosen                                                                                                                                                                                                                                               |
| Links into Runhall       | A link stays when it leads to an issue, a project or an objective with its tabs, their lists, or to a page or a routine that the chosen agent can open in a Shared thread. Any other becomes “(link removed)”, its words included. If a paragraph, heading, table row, footnote or block of code still holds a closed address or ID then, all of it goes, because a title may stand beside it. Private words that a message quotes are not found, and the dialog says so |
| What was reviewed        | The preview comes with a digest of all it shows and of the newest run. Sharing builds the preview again under the lock of the thread and compares. A difference copies nothing, and the dialog marks what is new                                                                                                                                                                                                                                                         |
| Pressing twice           | The new thread has the ID of the request. The same request finds the copy that exists. The same ID with another choice is refused                                                                                                                                                                                                                                                                                                                                        |
| The copy                 | An ordinary Shared thread owned by whoever shared it, with one complete run and an event of kind `copied` for each message. Sharing starts no work and costs nothing. The copy of a thread of an issue does not belong to the issue: the agent goes on in the thread it has                                                                                                                                                                                              |
| What the next model gets | The newest messages up to a quarter of its window, each marked as history that asks for nothing, and a hint that `read_thread` has the rest                                                                                                                                                                                                                                                                                                                              |

Neither thread knows the other. Nothing is synchronized, and a teammate cannot learn the ID of the original. The [research on sharing](../research/thread-sharing.md) says why. A summary that the person writes instead of the messages is not built, and neither is a list of citations beside the links in the text.

## Web and macOS clients

The first desktop app uses Electron on macOS and shares the full web interface, contracts, routing and server state. Keep the workspace server authoritative on both managed and self-hosted installations. Pairing for personal execution is optional. Windows desktop is a later candidate. See the [T3 Code comparison](../research/integrations.md#macos-desktop-and-t3-code).

Proposed design — bundle the web client in an isolated renderer. Expose a narrow, typed preload bridge for native capture, device pairing and local harness configuration. Validate the calling window, origin and arguments in the main process. Do not expose general IPC, filesystem access or tokens to web content. Check each capability independently. A signed-in user can record on the Mac and still run an agent on the company server.

## Meeting transcription and analysis

1. **Capture.** Bind the meeting to its workspace, audience, initiating member and optional issue. Combine timestamped microphone and optional computer audio on a common timeline. Keep display video out of the pipeline. Continue under the original meeting ID across pause, reconnection and input changes.
2. **Transcribe.** Stream provisional text to authorized viewers. Finalize the transcript with speaker labels, timestamps and explicit gaps. Imported text joins at this boundary. Save the revision once and make it independently readable.
3. **Delete audio.** Delete temporary audio on successful transcription without waiting for analysis. On retryable failure, enforce one fixed expiry. Proposed clock origin is recording stop or upload completion, with last received chunk as the fallback for an abandoned stream. Exclude audio from ordinary backups, logs, exports and page Trash. Require a compatible provider policy. [Deletion tests](../NON_FUNCTIONAL.md#nfr-17-temporary-audio-deletion)
4. **Analyze.** Dispatch the meeting transcription agent with a reference to the saved revision. Recheck access before reading and writing. Deduplicate deliveries by workspace, meeting and revision. Reconcile corrections with earlier outcomes. A failed analysis retries from text. Keep the exact prompts and action representation open. Executing a commitment requires separate delegation. [Meeting agent](../requirements/meetings.md#meet-14-process-a-transcript-with-the-meeting-agent)

## Decisions deliberately left open

- **Accounts.** Decide who may register on a public installation and how an operator recovers access without email. See the [foundation record](../meetings/2026-12-25/decisions.md#foundation-slice).
- **Execution.** The hosted worker is [our own loop on the Vercel AI SDK](../meetings/2026-12-25/decisions.md#agent-runtime). The approved [agent runs](agent-runs.md) design keeps every step in PostgreSQL and is built. How agents that write outside Runhall confirm their effects, and whether hosted agents get a sandbox, is still open.
- **Search.** It has [words and meaning](README.md#search), measured on a labeled set. Filters, a graph database and a reranker are open. Two small rerankers [brought little](../meetings/2026-12-27/search.md#what-was-chosen-and-what-was-not).
- **Desktop and audio.** Verify minimum macOS and Electron versions, signed packaging, supported browser inputs and transcription service retention before advertising compatibility.
- **Landing page.** Deferred. No marketing workspace.

## What the prototype asks of the architecture

The [story map](../PROTOTYPE.md) demonstrates proposed behavior only. Separate company membership from connection ownership and agent identity. Treat a shared session as an ordered history with a durable cursor, a versioned job and receipts for its effects. A viewer who reconnects needs to know what happened before the interruption and whether an external action is still uncertain.

Compare the [agent runtime candidates](../research/agents.md) on the same handoff and crash scenario. Test [workspace isolation](../research/workspace.md), [portable restore](../research/operations.md) and [provider billing](../research/providers.md) separately. The prototype cannot answer those engineering questions.
