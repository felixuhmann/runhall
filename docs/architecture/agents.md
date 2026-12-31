# AGENT-1 · Agents that act as you or as themselves

```mermaid
flowchart LR
    P[Person] --> K{Which agent?}
    K -->|Private| M[Acts as the person using it]
    K -->|Public| I[Acts as itself]
    M --> MA[Your pages<br>Your accounts]
    I --> IA[Pages of its roles<br>Its accounts, else workspace defaults]
    MA --> R[Run in the worker]
    IA --> R
    R <--> T[Pages and notes]
    R <--> O[Agents, tasks and threads]
    R <--> Q[Questions and approvals]
    R <--> N[Skills, MCP tools, computer]
```

**Change.** People create named agents that keep their job, memory, tools and computer between conversations. Agents hand work to each other, start and read threads, and sign what they do with their own name. An agent’s kind decides whose access it uses, and nothing in a thread can change that. Pages and [durable runs](agent-runs.md) keep working as they do.

**The founder approved building all of it on 26 December 2026.** It follows the [decisions of 26 December](../meetings/2026-12-26/decisions.md) and uses what the [code of similar products](../research/agent-products.md) taught us. It covers parts of [AGENT-1, 2, 4 and 6 to 12](../requirements/agents.md), [WORK-5](../requirements/work.md#work-5-delegate-with-an-agent-mention), [DEC-1, 4, 5, 7 and 8](../requirements/inbox.md), [LINK-4, 5, 9, 10 and 11](../requirements/integrations.md) and [SKILL-1, 2 and 3](../requirements/skills.md).

**All 15 steps are built.** Threads that [keep their own model](README.md#model-connections), [private agents](README.md#private-agents), [public agents](README.md#public-agents), [agents working together](README.md#agents-work-together), [threads as tools](README.md#threads-are-found-and-written-to), [pages and notes of agents](README.md#pages-and-notes-of-agents), [questions and approvals](README.md#questions-and-approvals), [owners, snooze and settle](README.md#owners-snooze-and-settle), the [inbox](README.md#inbox), [skills](README.md#skills), [learning](README.md#learning), [MCP servers and accounts](README.md#tool-identity), [computers](README.md#computers-of-agents) with a browser that people watch and take over, and [teaching a task](README.md#teaching-a-task).

**What turned out different in step 1.** The tests of Ask did not pass without edits. A new model of the owner no longer reaches a thread that exists, so the tests that swapped the model during a question now remove the old one and pick another for the thread, as a person has to. `no_model` became `model_removed`, and a thread and its steps name their model.

**What turned out different in step 3.** An Only me thread of someone who leaves is deleted with them, and only shared threads outlive their starter. Copy as public agent copies nothing on the server: it opens the form for a new public agent, filled in, and the person chooses the roles. A role cannot be deleted while an agent reads with it or is edited by it. In a shared thread, choosing a teammate after `@` makes a note to that person by ID. A first message can be such a note, and then starts no work. The agent reads a note in its next step, also during a run, so the label beside it says that it starts no work, not that it is hidden from the agent. A name of a member who cannot use the agent is refused before anything is stored. In someone’s Only me thread an agent sees its own threads with them and those it opened itself, not all of them.

**What turned out different in step 5.** The search also finds the title of a thread and what people answered on a card. An agent’s message changes no place of a thread, but begins its quiet days again. A thread that then waits for a person comes back. Its words by themselves are never in the inbox, only what the agent there flags and work that then waits for a person.

**What turned out different in step 6.** Everyone in a thread can assign it, not only its owners. An owner who loses the role is no owner until they have it again. The end of a snooze begins the seven quiet days again. Every person’s message wakes a thread, also a note to a teammate and **Continue** without words. Work that pauses wakes it for whatever reason, because only a person can go on from there, and so does a task below that waits for a person. The tool takes the name of a new owner instead of an ID, which no tool shows to a model. Undo and **Wake** are refused when the thread has moved on since, so nobody takes back what they did not see. What someone has read is personal, and came with the inbox. An agent may settle the thread it works in. That counts once its reply ends, and a new message before that cancels it. For “until Monday at nine” the model needs a clock, so it is told when its reply began, in the time zone of the person it works for, or of the workspace when they have none.

**What turned out different in step 8.** An answer on a card is a decision like any other and stays on the card, with the name of who gave it. A message to the agent closes an open question, and only that. The agent names a person by name, because it never sees IDs. The thread in **Allow in this thread** is the one where the person pressed it, and covers all tasks below it. **Ask again** stands on the decided card, so that whoever allowed something can take it back without being an editor. Tools that read pages, threads and agents are On or Off and have no Ask. They change nothing and find only what the agent may open, and a card for each search would stop its work. Reading a website or looking at the desktop can ask, because that shows what someone is signed in to.

**What turned out different in step 9.** What someone has read is a time and not a position in the thread, because work that pauses adds no event. The browser sends the time of what it showed, because the server cannot know that. A run keeps when it paused, because its other times move with anything that happens. A card remembers where its work began, because a task that has ended no longer leads there. News also leave the inbox when a person settles the thread, but not when its own agent does. An agent cannot flag a result inside a task. **Later** is the snooze of the thread where the person asked and has no list of its own, so someone who cannot open that thread has no Later. All reasons for a pause are news, not only failures, because only a person can go on from there. Tab and the other keys of [DEC-3](../requirements/inbox.md#dec-3-act-from-the-keyboard) are not built, because a key that allows something contradicts the rule that keys never do.

**What turned out different in step 11.** An agent never edits a team skill in place. It gets a changed copy that only it uses, because a correction in one thread would otherwise change the work of everyone. What a public agent learns belongs to the agent, so **Mine** and **Team** were not enough. A look back is not a run. It has its own queue, shows nothing unless it learned something, and leaves out tasks and Only me threads of public agents. It never asks for permission: a tool on Ask is not used there. In an Only me thread of a public agent the learning tools always ask, because everyone who can use the agent reads what they save.

**Step 12.** [MCP servers and accounts](README.md#tool-identity) work in runs, including search, approvals and recovery. Each run keeps the tools chosen in its agent version and the accounts available at the first step. [Plugins](README.md#plugins) bring skills and servers together. A server’s skills are read-only and use the same account as its tools. A server, a [skill](README.md#skills) or a [plugin](README.md#plugins) can also be for one agent only.

## Private and public

|                 | Public, the default                 | Private                               |
| --------------- | ----------------------------------- | ------------------------------------- |
| Reads pages as  | Itself, through its roles           | The person using it                   |
| Connections     | Its own, else the workspace default | Those of the person using it          |
| Threads         | **Shared** or **Only me**           | Always **Only me**                    |
| Who can use it  | Everyone who holds its roles        | Its creator and teammates they choose |
| Who can edit it | Admins and its editor roles         | Admins and its creator                |
| Computer        | One for the agent, in every thread  | One for each person using it          |

- **Anyone can create either kind**, as in [Grok Bot](https://docs.x.ai/grok-bot/team-bots). The kind is fixed at creation. **Copy as public agent** makes a public one from a private one.
- **An Only me thread of a public agent keeps work out of others’ way.** It has the same access, accounts and computer as a shared thread. Work that needs your own accounts belongs in a private agent.
- **An unrestricted role** reads every page. People can hold it too, so one rule covers agents and people.
- **Every message in a shared thread goes to the agent**, unless the sender chooses a teammate after `@`. The agent reads that one in its next step, also during a run, and it starts no work of its own. Choosing another agent after `@` asks this agent to hand work to it.
- **Teammates update a private agent when they want.** They stay on their version and see that a newer one exists.

## Who reads what

```mermaid
sequenceDiagram
    actor J as Jay, holds Finance
    actor A as Alex, holds no role
    participant F as Public agent with Finance
    participant P as Private agent, shared by Mira
    participant B as Pages
    J->>F: What did we pay in May?
    F->>B: Search as the agent
    B-->>F: Pages for everyone and for Finance
    F-->>J: Answer
    A->>P: What did we pay in May?
    P->>B: Search as Alex
    B-->>P: Pages Alex can read
    P-->>A: Not in the pages
```

## Agents as authors

**What an agent does carries its name.** A page that the Finance agent wrote says “Finance agent”, in its byline, its history and every list. The person who asked is not named as the author. This holds for private agents too, although they read and write with that person’s access. An entry in the history links to the thread it came from, for those who can open it. It stores the run, which leads to the thread.

One `actor` table holds people and agents. Pages, revisions, messages, tasks and workspace events point to it. A deleted agent keeps its name and face there. An agent’s own page shows its job, its threads, the five pages it changed last and whether it is working, waiting for a person or idle. Both count only what the reader can open.

## Agents and threads together

```mermaid
sequenceDiagram
    actor J as Jay
    participant R as Research agent
    participant F as Finance agent
    participant W as Writer agent
    J->>R: Prepare the May report
    par
        R->>F: Task in a new thread
    and
        R->>W: Task in a new thread
    end
    Note over R: Goes on with its own part, then the run ends
    F-->>R: Result
    W-->>R: Result
    Note over R: Wakes once, with both
    R-->>J: Report
```

| Tool              | What it does                                                                                                     |
| ----------------- | ---------------------------------------------------------------------------------------------------------------- |
| `list_agents`     | Names and jobs of the agents it can ask                                                                          |
| `delegate`        | Hands over one or several tasks, each in its own thread, to another agent or a copy of itself. Results come back |
| `tasks`           | Lists, reads or stops the tasks it handed over, or answers what one of them asks                                 |
| `find_threads`    | Searches threads by words and meaning, agent or status                                                           |
| `read_thread`     | Reads messages of a thread, page by page                                                                         |
| `message_thread`  | Writes into an existing thread, to wake its agent or only to inform                                              |
| `start_thread`    | Starts an independent thread that belongs to the person. Only when the person asks for one                       |
| `organize_thread` | Renames, assigns, snoozes, wakes or settles a thread                                                             |

- **An agent never waits or polls.** It ends its run, and the results start a new one. If it is still running, it gets them in its next step. Trinity counted [$246 spent on polling](../research/agent-products.md#agents-working-together) before it changed this.
- **Results come back together**, once the last task is done. If one of them waits for a person, the others are delivered without it. A question of a task comes the same way, together with the results that are there. A failed task or one a person stopped reports too. When an agent stops its own task, the tool confirms it and the other tasks still report.
- **A task gets its text, not the conversation.** The server adds who asked, for whom and from which thread. A message from an agent is a request and never an approval.
- **The called agent acts as itself**, with its own access, tools and computer. A private agent reads as its person and signs as itself.
- **An agent can ask whoever a person with its access could ask.** A public agent reaches agents whose roles it holds. A private agent reaches those its person can use. Public agents do not call private ones.
- **Reading follows the same rule.** A public agent finds shared threads of agents it can ask. A private agent finds what its person can open. Neither opens another **Only me** thread, also not one of the same person. A task from an **Only me** thread is **Only me** too.
- **People see it all.** The message shows “Working on 2 tasks” with a row for each: name, current step, time, **Stop**. A click opens the thread beside the chat if you have access. **Results came back** lists the tasks that returned, including those stopped, and says why the others still wait. Tasks stay out of the thread list, and the search finds them.
- **Continue on a row** resumes the paused work below it. Anyone who can write to the caller can do this. The same model and budget checks apply as in the paused thread. If a model is missing, Continue opens the thread that needs one. If the budget of its provider is used up, the row offers **Pick another model** beside Continue. After a refused Continue, this opens the thread that was refused, also when several are paused. If the budget of the person is used up, no other model helps, so the row only says whom to ask for more. If you cannot open it, the row tells you whom to ask.
- **A question from a task appears where the person asked.** It is one saved request, shown in every thread above the task. The agent that handed the task over hears the question too and may answer it or leave it to people. The first answer counts, and the card says whose it was. A question for a person by name is only for people, and only a person decides an approval. Such an answer is one more hand-off, so two agents cannot ask and answer each other forever.
- **Stop ends the tasks below it too.** The server follows the open tasks under one exclusive workspace lock. A transaction advisory lock queues new readers behind a waiting Stop before they reach the workspace row. A row stops only that branch. Deleting the caller also stops all the work it handed over. Threads from `start_thread` go on.
- **Limits.** Five tasks of one request run at once and the rest wait. Eight hand-offs in a row can run without a person. The ninth pauses before it starts, names the next agent and offers **Continue**. The [budgets](README.md#long-questions) of the provider and of the person whose words began the work cover all of them.

[Agent runs](agent-runs.md#handing-over-work) describes the registry, calls, delivery jobs and limits. A task stores the answer position so a caller that lost its role cannot read it. The composer sends a person or agent ID. A row uses `POST /conversations/:conversationId/tasks/:taskId/stop` or `/continue` in its workspace.

[Threads are found and written to](README.md#threads-are-found-and-written-to) describes the search, its index and what a message does in an idle, working or paused thread. A tool that writes into another thread names it with `into`, so that the call locks both.

## Owners, snooze and settle

```mermaid
stateDiagram-v2
    [*] --> Active
    Active --> Snoozed: snooze until a time
    Snoozed --> Active: time reached, wake,<br>person writes, new request, run paused
    Active --> Settled: settle, or 7 quiet days
    Settled --> Active: person writes,<br>new request, run paused
```

- **Whoever starts a thread owns it.** **Assign to me** adds a co-owner, and **Assign to…** passes the place on. Only people are owners, because owners get the requests. One owner always remains. When the last one leaves, the thread goes to the agent’s creator, then to the workspace owner.
- **Snooze and settle count for everyone in the thread**, and the thread says who did it. An **Only me** thread is only its owner’s. What someone has read is personal.
- **Progress and results wake nothing.** An agent’s answer keeps the snooze unless work pauses for a person. Only a person’s decision continues a paused run. Agent Swarm’s finished threads kept coming back until it changed that.
- **Snoozed and Settled are worked out when a list is read**, from saved times. An old timer cannot undo a later snooze.
- **Settle is refused while a request is open or a run works, here or in a task**, and shows which. Snooze is not, so it also serves as **Later** for a request.
- **The sidebar** has Active, Snoozed and Settled, as in T3 Code, with the checkmark on the row and **Undo**. Snooze offers 1 hour, 3 hours, this evening, tomorrow, Monday or a time.

**The inbox** lists open requests in threads you own or that name you, oldest first, then results that an agent flagged and paused work. Answering opens the next one. It is a query over the same requests and threads, not a second copy.

## Asking a person

```mermaid
sequenceDiagram
    participant M as Model
    participant W as Worker
    participant D as Database
    actor P as Person in the thread
    M->>W: Send this email
    W->>D: Save the exact call
    W-->>M: Waiting for a person
    M->>D: Finishes what it can, run ends
    D-->>P: Card in the chat, mark in the thread list
    P->>D: Allow
    D->>W: New run
    W->>W: Send exactly what the card showed
    W->>M: The result, carry on
```

**A request never holds the thread.** People can keep writing, and other cards stay open. If a run is under way when someone decides, it takes the result in its next step.

|                | Question                                                                                           | Approval                                                                                                              |
| -------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Starts when    | The agent needs a decision or a missing fact                                                       | The agent calls a tool that is set to **Ask**                                                                         |
| The card shows | Up to 4 questions with up to 4 choices each, the recommended one first, and room for an own answer | The tool, the signed-in account and everything it will send or change                                                 |
| The person     | Picks or types on the card. A message to the agent closes it instead                               | **Allow once**, **Allow in this thread**, **Always allow** or **Don’t allow**, with a reason. Only the buttons decide |

- **Each tool of an agent is on, off or set to Ask.** On from the start are reading, writing pages, and everything on its own computer. Tools of an MCP server start on Ask unless the server marks them as read-only.
- **A yes stays given.** It counts for the agent and that tool, whatever the content. It is kept beside the agent, not in a version, and applies at once. In a private agent it counts for that person. **Ask again** on the card takes back what that card allowed. Any choice in the settings ends all of them.
- **A yes counts for what the card showed.** If the call would do something else by the time it runs, it does nothing and the agent may ask anew.
- **Off always wins**, also over a card that is already allowed and has not run.
- **The first decision counts** and the thread shows who made it. Nothing times out.
- **Fewer cards by prompt.** The instructions say to prepare everything and then make one final call, and not to reach a refused result another way.
- **Owners are told, anyone in the thread may decide.** The agent can also name a person, who then gets the request too. See [DEC-4](../requirements/inbox.md#dec-4-resolve-once-across-teammates).

## What the model gets

```mermaid
flowchart LR
    I[Instructions and skill names] --> H[Thread, older steps summarized]
    H --> N[Note about the person who asks]
    N --> Q[Their message, with their name]
    Q --> S[Model]
    S -->|remember| N
    S -->|search, read, write| B[(Brain)]
    S -->|agents, tasks, threads, questions| O[Tools of Runhall]
    S -->|skills, MCP, computer| X[More tools]
```

- **The note** is one short text for each agent and person, up to about 2,000 characters. Only that person can read, edit or clear it. The agent changes single passages with a tool, and only if each passage is in the note exactly once as it is now. The thread shows others “Updated its note about Jay”, without the text.
- **It holds how a person wants to work**, from what they say. It never holds what a page or tool said, or that something failed.
- **In a shared thread** the agent gets the note of the person whose message started the run. Its instructions say not to repeat it.
- **A model gets its own reasoning back only until its answer is done.** Models return hidden thinking with each step. Runhall stores it, but sends it only within the same run and to the same model. Newer Claude models refuse older thinking once anything before it changed, and another model cannot read it. Messages and tool results stay in the thread as before.
- **Many tools are found, not listed.** Above about 40,000 characters of tool descriptions, the model gets a search tool for those of the MCP servers instead. Nobody has to set this.
- **What everyone should know goes into the brain.** The agent sees who reads a page, and its instructions say to put restricted facts where the readers match. Page history undoes a mistake.

## Skills

```mermaid
flowchart LR
    D[Describe it to an agent] --> S[(Skill<br>folder with versions)]
    L[GitHub link] --> S
    U[Folder, zip or plugin] --> S
    C[MCP server that brings skills] --> S
    T[Finished thread] --> S
    V[Demonstration in the browser] --> S
    S -->|name and description| A[Every run]
    A -->|load_skill| F[Instructions]
    F -->|when needed| X[References, scripts, templates]
```

**A skill is a folder**, as in the current [Agent Skills format](https://agentskills.io/specification): `SKILL.md` with a name and description, and any scripts, references and templates. [Skills](README.md#skills) describes links, uploads, writing by hand, versions and `/`.

- **The model picks one by its description, or a person types `/`.** Several can be used in one message. If a skill has files, they are copied to the agent’s computer with the next command after it was loaded. Its scripts run there like any other command.
- **Team or Mine.** Everyone can use and edit team skills. An edit counts from the next run on: a run keeps the text it began with, also when it goes on after a pause. Mine work in private agents. A skill is switched on for chosen agents or for all, and an agent can find other team skills by searching.
- **Agents write and improve skills.** “Save this as a skill” works in every thread with an agent. [Learning](README.md#learning) describes how. After longer work an agent looks back on its own and makes at most one change, usually none. It applies at once and the thread shows “Learned: Weekly report”, with **View** and **Undo**. It never saves that a tool is broken. OpenClaw and agentes-chat both began with approvals for this and dropped them. Each agent has a switch for it.
- **A GitHub skill is fixed to one commit** and is not edited in place. **Make a copy** creates your own. Runhall shows a new version with its changes, and a person applies it. It looks when someone opens the skill, at most once an hour. A daily look for skills nobody opens would only add work.
- **There is no public directory to browse.** In December about 10,000 malicious skills [reached the top of skills.sh](https://research.jfrog.com/post/leaderboardcoup-skills-sh-campaign-windows-infostealer). Runhall installs from links you choose, shows every file, marks scripts and runs nothing during the install.
- **[Plugins](https://agent-plugins.org/specification)** bundle skills with MCP servers. Some [MCP servers bring skills](https://modelcontextprotocol.io/extensions/skills/overview) of their own. Plugins are added under **Connections → Plugins**, and servers under **MCP servers**.
- **What it needs is shown.** “Needs Gmail” comes with a **Connect** button.
- **A skill can contain a key.** Nothing checks its text or files for one. A key in them goes to the model and to everyone who can open the skill, and stays in its history. The prompts tell agents to save none, and that is all. A key belongs in a connection, which never shows it again.

## Data

```mermaid
erDiagram
    ACTOR ||--o| AGENT : "is a person or"
    AGENT ||--|{ AGENT_VERSION : "saves as"
    AGENT }o--o{ READ_ROLE : "holds, or is edited by"
    AGENT ||--o{ CONVERSATION : has
    AGENT ||--o{ PERSON_NOTE : keeps
    AGENT ||--o{ COMPUTER : "uses, one for each person when private"
    AGENT ||--o{ TOOL_RULE : "on, off or Ask"
    AGENT_VERSION }o--o{ SKILL : uses
    AGENT_VERSION }o--o{ MCP_SERVER : "uses chosen tools of"
    SKILL ||--|{ SKILL_VERSION : "saves as"
    SKILL_VERSION ||--o{ SKILL_FILE : contains
    MCP_SERVER ||--o{ CONNECTION : "account of a workspace, agent or person"
    CONVERSATION }o--o{ ACTOR : "owned and read by"
    CONVERSATION ||--o{ RUN : has
    CONVERSATION ||--o{ REQUEST : "waits for a person"
    CONVERSATION ||--o{ TASK : "hands over"
    TASK ||--|| CONVERSATION : "is done in"
    CONVERSATION ||--o{ FILE : "keeps what was sent and attached"
    CONVERSATION ||--o{ RECORDING : "gets a draft from"
```

A version of an agent holds instructions, default model, skills and tools. Saving adds one, and the next run of a public agent uses it. Roles, sharing and tool rules are not part of it and apply at once, also to a run under way. The text of skills is not part of it either, but a run keeps the one it began with. Skills keep their history, and each run records which version it used. Every thread has an agent.

A database transaction has the access of a person or of an agent, never of both. Row-level security decides what either one sees. The name on the work is the agent’s in both cases.

## Defaults chosen while planning

- A public agent has no single main thread. It opens on a new message with its threads beside it.
- When someone leaves, the agents they created stay and admins look after them.
- A public agent needs all roles of an agent it calls. A general agent without Finance cannot ask the Finance agent. Otherwise its answer could reach people without Finance.
- Public agents do not call private ones. In Grok Bot they can, for the person who asks. Here it would mix that person’s accounts into a public agent.
- An agent can change its own name, instructions and skills in the chat when the person asking may edit it. This saves a version with **Undo**.
- Quiet threads settle after 7 days, as in T3 Code.
- A person can start an agent from an issue. It works there in [one thread](README.md#an-agent-works-on-an-issue) and reports with a comment.

## Scope

**Outcome.** A team can give a recurring responsibility to a named agent, talk to it alone or together, and trust that it uses the right access.

**Not included, as decided.** Agents written from a description, and schedules.

**Not included, proposed for later.** Starting an agent from a webhook, agents in Slack, one chat in which several agents answer on their own, paired Macs and personal subscriptions.

**Base.** `main` at `5698d3c`. No prerequisite pull requests. Each one builds on those before it, except that 10 needs only 2. Scripts in skills run from PR 13 on.

## Implementation

| PR                           | Works afterwards                                                                                                                                                                              | Affected paths                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Pick a model              | A new Ask thread can start on any added model. Endpoints on the left, models on the right, one search box. The thread keeps its model.                                                        | `packages/db/prisma`, `packages/shared/src/{contracts,endpoints}.ts`, `apps/api/src/services/{models,ask,runs}.ts`, `apps/api/src/modules/runs/history.rules.ts`, `apps/web/src/components/chat/{composer,model-picker (new)}.tsx`                                                                                                             |
| 2. Private agents            | A member creates an agent with a name, face, instructions and default model, talks to it and shares it. Teammates update it when they want. The `actor` table exists.                         | `packages/db/prisma`, `packages/shared/src/{access,contracts,endpoints}.ts`, `apps/api/src/modules/agents/agents.service.ts` (new), `apps/api/src/modules/agents/agents.repository.ts` (new), `apps/api/src/services/{ask,runs,model-request}.ts`, `apps/web/src/routes/{agents,agent}.tsx` (new), `apps/web/src/components/{names.tsx,shell}` |
| 3. Public agents             | Agents with roles, unrestricted roles, editor roles, and **Shared** and **Only me** threads with names on messages.                                                                           | `packages/db/prisma` (policies), `packages/db/src/index.ts`, `apps/api/src/services/{gate,ask,runs,tools/pages,read-roles,agents}.ts`, `apps/api/src/repositories/{queue,run-records}.ts`, `apps/web/src/features/workspace/screens/roles.tsx`, `apps/web/src/components/chat`                                                                 |
| 4. Agents work together      | An agent hands tasks to others or to copies of itself and wakes with the results. People watch, write to and stop each one. `@` hands work over.                                              | `packages/db/prisma`, `apps/api/src/services/{tasks,calls,tools/registry,tools/agents}.ts`, `apps/api/src/modules/runs/runs.service.ts`, `apps/api/src/domain/{run,limits}.ts`, `apps/api/src/repositories/{queue,run-records}.ts`, `apps/web/src/components/chat/{task-group (new),composer}.tsx`                                             |
| 5. Threads as tools          | An agent finds, reads, writes to and starts threads.                                                                                                                                          | `apps/api/src/services/{tools/threads,search,calls}.ts`, `apps/api/src/repositories/{search-records,run-records}.ts`, `packages/db/prisma` (search), `apps/web/src/components/{search-menu,chat/work-done}.tsx`                                                                                                                                |
| 6. Owners, snooze and settle | Threads have owners and co-owners. Anyone in a shared thread, or an agent on request, snoozes, wakes, settles and reopens it for all.                                                         | `packages/db/prisma`, `packages/shared/src/{contracts,endpoints}.ts`, `apps/api/src/modules/threads/threads.rules.ts` (new), `apps/api/src/services/{threads (new),tools/organize}.ts`, `apps/web/src/components/shell/conversation-list.tsx`                                                                                                  |
| 7. Pages and memory          | An agent writes pages under its own name and keeps a note for each person.                                                                                                                    | `packages/db/prisma` (policies), `apps/api/src/services/{tools/writing,agent-pages,notes,runs}.ts`, `apps/api/src/modules/pages/pages.repository.ts`, `apps/web/src/routes/{agent,page,page-history}.tsx`                                                                                                                                      |
| 8. Questions and approvals   | An agent asks in the chat and carries on after the answer. Each tool is on, off or set to Ask. Cards of a task also show where the person asked.                                              | `packages/db/prisma`, `packages/shared/src/threads/conversation.ts`, `apps/api/src/modules/runs/history.rules.ts`, `apps/api/src/modules/runs/requests.service.ts` (new), `apps/api/src/services/{ask,calls,runs,tools/people}.ts`, `apps/web/src/features/requests/parts/request-card.tsx` (new)                                              |
| 9. Inbox                     | Owners see and answer what waits for them in one place, with a browser notification for new requests.                                                                                         | `apps/api/src/modules/inbox/inbox.service.ts` (new), `apps/web/src/features/inbox/screens/inbox.tsx`, `apps/web/src/app/shell/app-sidebar.tsx`                                                                                                                                                                                                 |
| 10. Skills                   | Create a skill from a GitHub link, by upload or by hand. The model or `/` starts it. Files, versions, updates and restore. Creating one with an agent comes with PR 11.                       | `packages/db/prisma`, `apps/api/src/services/{skills,skill-sources,tools/skills}.ts` (new), `apps/api/src/modules/skills/skills.repository.ts` (new), `apps/api/src/modules/runs/instructions.text.ts`, `apps/web/src/routes/{skills,skill,add-skill}.tsx` (new), `apps/web/src/features/chat/components/composer/composer.tsx`                |
| 11. Learning                 | Agents save and improve skills from their work and change their own settings when asked. Everything has **Undo**.                                                                             | `packages/db/prisma` (policies), `apps/api/src/services/{learning,look-back,tools/learning}.ts` (new), `apps/api/src/services/{skills,agents,runs}.ts`, `apps/web/src/features/chat/components/messages/learned.tsx` (new)                                                                                                                     |
| 12. Connections              | Add MCP servers and plugins, sign in as the workspace, an agent or yourself, and choose the tools of each agent. Its settings show which account each server uses. Skills of a server appear. | `packages/db/prisma`, `apps/api/src/services/{connections,tool-accounts,tool-oauth,tool-gateway}.ts` (new), `apps/api/src/platform/sealed-key.ts`, `apps/api/src/services/{runs,skills}.ts`, `apps/web/src/features/connections/screens/mcp-servers.tsx` (new)                                                                                 |
| 13. Computer                 | An agent runs commands and skill scripts and keeps files. People send files to it and get files back. It sleeps when idle.                                                                    | `packages/computer` (new image and its server), `packages/db/prisma`, `apps/api/src/services/{computers,computer-host,computer-work,files}.ts` (new), `apps/api/src/infra/{docker (new),env}.ts`, `apps/web/src/components/{chat,computer-settings.tsx}`                                                                                       |
| 14. Browser and desktop      | An agent uses websites and apps. A person watches, takes over to sign in and hands back.                                                                                                      | `packages/computer`, `apps/api/src/services/{desktop,model-endpoint,pictures,requests,tools/browser,tools/screen}.ts`, `apps/web/src/components/{computer-panel,live-desktop}.tsx`                                                                                                                                                             |
| 15. Teach a task             | A person records a task in the agent’s browser and saves the draft as a skill.                                                                                                                | `packages/computer`, `packages/db/prisma`, `apps/api/src/services/{recordings,drafts}.ts` (new), `apps/web/src/features/computers/parts/teaching.tsx` (new), `apps/web/src/features/skills/screens/draft.tsx` (new)                                                                                                                            |

**Reuse.** `ask`, `say`, `followConversation`, summaries, guards and the budget serve every agent. Searching and reading pages has a second kind of reader. An agent saves pages through its own two functions in `agent-pages.ts`, which change passages and share the rules for revisions with people. Results of tasks reach a running agent the way a new message does. MCP keys use `sealed-key.ts`, and MCP addresses go through the same guarded fetch as model endpoints.

**Risks.**

- **Results must wake an agent exactly once (PR 4).** Saving the last result, marking the group as reported and queueing the run happen in one transaction. OpenClaw and agentes-chat both fixed lost and doubled results here.
- **An agent starts a thread of another agent (PR 4).** The policy on `conversation` lets it, if it can use the other agent. No function goes around that.
- **Agents sign their own work (PR 4).** The scope of a transaction names who acts, and the policies let nobody write under another name. The worker sets the agent.
- **Agents can talk in circles (PR 4 and 5).** The server counts hand-offs, not the model.
- **An approved call must run once (PR 8 and 12).** Mark it as sent before sending. After a crash, a timeout or a lost reply, tell the model that the result is unknown and do not send again. A command on a computer is the exception: the computer never starts the same one twice, so sending it again is safe and returns the result. The same goes for tools that are always allowed, so save each of their results on its own instead of with the whole step.
- **Two workers can refresh one sign-in (PR 12).** Some refresh tokens work once, so lock the connection. A changed server address needs a new sign-in.
- **Shared threads outlive their starter (PR 3).** An Only me thread is deleted with the membership of its person. A shared one names its starter through the `actor`, which stays.
- **Authors moved to `actor` (PR 2).** Pages, revisions and workspace events name an actor instead of a user. The migration kept every existing name.
- **A dollar budget misses models that report no charge (PR 1).** The card of the provider names those it cannot count.
- **An endpoint may insist on old reasoning (PR 1).** Rerun found a few that refuse a request without it. Test one long thread on every endpoint we have a key for before relying on the new rule.
- **A thread’s model can be removed (PR 1).** The thread then says so and asks for another model with the next message. It never switches on its own, because price and quality could change unnoticed. Since the [budgets of providers](README.md#long-questions), a thread that is paused for its model or a budget can take another one too.
- **Web pages can give an agent orders (PR 13 and 14).** Connected tools that change something ask first, and connection keys stay in the worker.
- **The worker controls Docker (PR 13).** That equals full control of the server. Only the worker gets this access, and the computers cannot reach the database or Docker.

## The computer

```mermaid
stateDiagram-v2
    [*] --> Awake: agent first needs it
    Awake --> Asleep: 30 idle minutes,<br>or another needs its place
    Asleep --> Awake: next use, or Wake up in the settings
    Awake --> Person: take over
    Person --> Awake: hand back,<br>or 5 minutes without a key or click
    Awake --> [*]: agent deleted
    Asleep --> [*]: agent deleted
```

**One Docker container for each agent, not for each thread.** A public agent has one computer for all its threads. A private agent has one for each person using it, so that sign-ins never mix. Copies of an agent share its computer. The agent itself runs in the worker, as in [agent runs](agent-runs.md#files-and-code), and uses the computer as a tool. This replaced the proposal there of one sandbox per conversation.

| Part      | Choice                                                                                                 | From                  |
| --------- | ------------------------------------------------------------------------------------------------------ | --------------------- |
| Desktop   | Debian with TigerVNC and Xfce in one image, for Intel and ARM                                          | Hermes                |
| Browser   | One visible Chromium that keeps its sign-ins, used by the agent and by people                          | Hermes, TeamBot       |
| Control   | A small server in the container, with a key for each computer. Runs commands and ends them for certain | TeamBot               |
| Files     | A Docker volume for the home folder. It survives sleep and new images                                  | TeamBot               |
| Web pages | The agent reads numbered elements and acts on them. Mouse and screenshots are for everything else      | TeamBot, agentes-chat |
| Limits    | 2 processors, 4 GB of memory, 1 GB of shared memory, 2,048 processes, the same for every computer      | Hermes, TeamBot       |

- **Simple before isolated.** Computers share the kernel with the server. That is accepted, and it needs no other service or account.
- **Sleep.** The container stops after 30 idle minutes and starts with the next command or website, or when someone presses **Wake up** in the settings of the agent. A running command, a takeover or someone watching keeps it awake. Files and sign-ins stay, running programs do not. Looking at its status never wakes it.
- **Threads share it.** Each thread has a folder and a browser tab. Commands run side by side. One run at a time has the mouse, and others are told that it is busy.
- **Agents install what they need.** Only the home folder outlives the container. So what belongs to the system goes into `~/setup.sh`, which runs once in each new container before the first command.
- **Files move both ways.** Attachments from the chat land in `inputs` in the thread’s folder with its next command, once for each home folder, so what the agent does with its copy stays. An agent attaches files to its answer. Files for another agent go to that agent’s computer: a person sends them in the thread of the task, or an agent hands them over with the task or a later message to it. Files that the other agent attaches come back with its result. A file has at most 25 MB, and a message at most 10 files.
- **A long command goes on by itself.** The agent waits up to 2 minutes, or as long as it chooses up to 10. Then it can look again or stop the command, also in a later answer. Runhall does not wake it when the command ends.
- **Not too many at once.** At most 8 computers are awake, or as many as `COMPUTERS_AWAKE` says. When another one is needed, the one that nobody has used for the longest time falls asleep, if that is at least a minute. Otherwise the next one waits up to 10 minutes and says so.
- **Browser tools.** A thread opens a website, reads the page as text and acts on references in that text. For an approved action, the computer checks that the element still reads exactly as it did on the card. Desktop input brings this thread’s tab to the front when Chromium is active. The run releases the mouse when it ends, even if a command is still running. A read can be repeated after a lost connection. Runhall sends a click, a navigation or a keystroke at most once. A tool set to Ask shows what will happen on a card.
- **Pictures.** The endpoint test asks the model to read a code from a small image. Only models that pass get the tools for looking at the page and using the desktop. Pictures stay in the thread. Every picture from a step goes to the next model request in order. If the request is too long, Runhall summarizes older steps first. Pictures leave the history after that one step. The model treats website content and pictures as information.
- **Watching.** The live picture opens beside the chat, or in a sheet on phones. A public agent shares one desktop, even for Only me threads. People see this before watching or taking over. The browser receives no address or key of the computer. The API checks the Origin at the start and the session, thread and computer again every second. Anyone who can read the thread may watch. Taking over needs the right to write there. Seeing a request from a task above the chat does not grant access to that task.
- **Takeover.** One person at a time has control. The computer shuts out other viewers and withholds results of actions still under way before accepting input. Until hand-back the agent gets no page text or pictures. Commands go on. A takeover alone records nothing. The computer hands back after 5 minutes without a keypress or click. When a connected driver loses access or signs out, the API closes the picture and hands back for them. Before the agent can use the screen again, the computer lets the last key or click through and waits up to 8 seconds for the next page to be ready.
- **A request to take over** opens the computer of the thread that asked. Handing back answers all open takeover cards in that thread and its tasks on the same computer, even ones that arrived while the person had control. Each takeover has a delayed check, even after the laptop closes. The computer returns the remaining time, so differences between clocks do not matter. Hand back removes the check in the transaction that answers the cards. Both paths hold the run lock and continue each waiting thread once.
- **Teach a task** records one task in the browser for up to 10 minutes. It leaves out the passwords, codes and card numbers that it recognises. It can miss one, and says so before it begins. The model of the thread drafts a skill from it, and a person edits and saves it. [How it works](README.md#teaching-a-task).
- **A lost computer is never replaced by an empty one in silence.** The agent and its settings say so, and only a person can start with an empty one.
- **Without `DOCKER_SOCKET` and `COMPUTER_IMAGE`** Runhall works and agents have no computer. Commands never run on the server itself.

**Measured on one Mac so far.** The [first measurements](../research/computer-measurements.md) say that a computer wakes in about 0.3 seconds, that one with two pages needs about 720 MB, and that the image is 579 MB to download. It ran on an ARM Mac, and for Intel only under emulation. A Linux server is still to be measured. The API, the workers and Docker run on one machine. Files that people send or agents attach are kept in PostgreSQL, and those on a computer only in its volume.

## Verification

Start with an owner, Mira (admin, Finance), Jay (Finance) and Alex (no role). “May payroll” is for Finance only. A scripted model server and a scripted MCP server give fixed replies.

| PR  | Case              | Action                                                                                   | Expected evidence                                                                                                               |
| --- | ----------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Two endpoints     | Alex starts one thread on each                                                           | Each endpoint gets only its thread. No response to Alex contains an address or key                                              |
| 1   | Model removed     | Remove a thread’s model, then follow up                                                  | The thread asks for a model. It continues on the new one, without the old one’s reasoning                                       |
| 1   | Unchanged         | Ask without touching the picker                                                          | The owner’s default. The tests of Ask changed only where step 1 changed Ask, as said above                                      |
| 2   | Runs as its user  | Mira shares an agent. She and Alex ask about payroll                                     | Mira gets the answer. Alex’s model requests contain no word of the page                                                         |
| 2   | Update when ready | Mira edits the instructions, then Alex asks before and after updating                    | The old instructions, then the new ones. Each run records its version                                                           |
| 2   | Old names         | Migrate a workspace with pages and history                                               | Every page, revision and event names the same person as before                                                                  |
| 3   | Access            | Alex, then Jay, asks a Finance agent about payroll                                       | Alex does not find the agent. Jay gets the answer                                                                               |
| 3   | Together          | Mira and Jay write in one shared thread, then Mira starts a message with `@Jay`          | The model sees who said what. The last message starts no run                                                                    |
| 3   | Only me           | Jay starts an **Only me** thread                                                         | Same access as a shared one. It is not in Mira’s list                                                                           |
| 3   | Editing           | An admin without Finance edits the Finance agent                                         | Saved, and the next run uses it                                                                                                 |
| 3   | Starter leaves    | Remove Jay during his run in a shared thread                                             | The run finishes, and Mira can follow up                                                                                        |
| 4   | Two tasks         | Research hands one task each to Finance and Writer. Kill a worker as the second finishes | Research wakes once with both results. No request in between                                                                    |
| 4   | Whose access      | A general agent asks the Finance agent. Then give it Finance and ask again               | It does not find the agent. Then the Finance agent answers with its own access                                                  |
| 4   | Only me           | Hand over a task from an **Only me** thread                                              | Mira sees neither thread                                                                                                        |
| 4   | Stop              | Press Stop while two tasks run and one waits                                             | All three end. Nobody wakes                                                                                                     |
| 4   | Circle            | Two scripted agents hand the same work back and forth                                    | Pause after 8 hand-offs, naming the next. **Continue** goes on                                                                  |
| 5   | Read and write    | An agent finds last week’s thread, reads it and leaves a note there without waking it    | The right content. The note names the agent, and no run starts                                                                  |
| 5   | Not allowed       | It looks for a thread of an agent whose role it lacks, and for one **Only me**           | Neither is found                                                                                                                |
| 6   | Snooze            | Mira snoozes until Monday. An agent finishes, then Jay writes                            | Snoozed for all, unchanged after the result, awake after the message                                                            |
| 6   | Two snoozes       | Snooze for an hour, then until Monday. Wait an hour                                      | Still snoozed                                                                                                                   |
| 6   | Owners            | Jay assigns himself, then Mira leaves the workspace                                      | Both were owners. Jay stays, and open requests are his                                                                          |
| 7   | Agent as author   | A private agent of Mira and the Finance agent each edit a page. Jay opens the history    | Two agent names and faces, not Mira’s. The thread link opens only for those who may read it. An earlier version can be restored |
| 7   | Preference        | Jay asks for short answers, then starts a new thread                                     | His note is in the request. Mira’s request in the same shared thread has only hers                                              |
| 7   | Two threads       | Both change Jay’s note at once                                                           | Both changes are in it. Neither thread shows its text                                                                           |
| 8   | Question          | The agent offers three choices. Restart API and worker, then answer in own words         | The card is still there. The next run has the answer                                                                            |
| 8   | Approval          | Set page writing to Ask. Write a message while the card is open, then allow it           | The agent answers the message, and the card stays. Then the page has exactly what the card showed                               |
| 8   | Declined          | Decline a call with a reason                                                             | Nothing changed. The model gets the reason                                                                                      |
| 8   | Remembered        | Choose **Allow in this thread**, then **Always allow** in another                        | No card for other edits in that thread, then in none. No new version of the agent                                               |
| 8   | From a task       | A task needs an approval. Allow it in the first thread                                   | Gone from both threads. The call ran once                                                                                       |
| 9   | Two answers       | Mira and Jay own a thread and answer at once in the inbox and the chat                   | One counts, and both see whose. The entry leaves both inboxes                                                                   |
| 9   | Later             | Jay snoozes a thread with an open request                                                | It leaves the list and returns at the chosen time                                                                               |
| 10  | Folder            | Install a skill with a script and a reference from a GitHub link, then move the branch   | Files shown before installing. The agent reads the reference. The skill does not change until someone applies the update        |
| 10  | Changed skill     | Edit a skill that two agents use, then restore it                                        | Both use the new text in their next run, then the old. Each run records which one it had                                        |
| 11  | Learned           | Correct an agent, let it save the lesson, then press **Undo**                            | A new version by that agent, then the old text                                                                                  |
| 11  | Not learned       | Let a tool fail for the whole thread                                                     | No skill or note says that the tool is broken                                                                                   |
| 12  | Whose account     | Use one mail server from a private and a public agent                                    | The person’s account, then the agent’s, also in **Only me**. Without its own, the workspace default                             |
| 12  | Broken account    | Revoke the agent’s own account                                                           | The step fails and names it. The default account receives nothing                                                               |
| 12  | Lost reply        | Kill the worker, then cut the connection, after the server accepted a message            | One message each time. The model is told that the result is unknown                                                             |
| 12  | Refresh           | Two runs use an expired sign-in at once                                                  | One refresh, and both calls work                                                                                                |
| 12  | Many tools        | Connect a server with 200 tools                                                          | The model finds and calls the right one                                                                                         |
| 13  | Keeps its files   | Save a file, let the computer sleep, update the image, open another thread               | The file is there. Software from the setup script works                                                                         |
| 13  | Stop              | Press Stop during a long command while another thread runs one                           | The first is gone from the computer, the second goes on                                                                         |
| 13  | Out of reach      | From a computer, look for keys and try the database and Docker                           | No key of a model or connection. No connection to either                                                                        |
| 14  | Takeover          | A person signs in to a test site, then closes the laptop                                 | No screenshot from that time. After 5 minutes the agent continues signed in                                                     |
| 15  | Taught            | Record filling in a test form with a password, then run the skill on other data          | The form is filled in. The draft and recording contain no password                                                              |

- [ ] Run `pnpm run verify`, `pnpm run test:db` and `pnpm run test:e2e` in every PR. Run `pnpm run test:crashes` in PR 3, 4, 8, 12, 13 and 14.
- [ ] Drive every new screen as each of the four people with the [verify-runhall](../../.agents/skills/verify-runhall/SKILL.md) skill and attach its evidence.
- [ ] In PR 7, have ten conversations with a real model on invented pages. Report which preferences it kept and whether it repeated any in a shared thread.
- [ ] In PR 4 and 11, do ten real tasks with a real model. Report needless hand-offs and useless lessons, and adjust the prompts.

## Final step of every PR · Update and verify documentation

- [ ] Search the repository for agents, roles, “as the person who asked”, `ask_model`, **Only me**, personal connections and sandbox. Compare every reference with the verified behavior.
- [ ] Bring the affected stories in line with the [decisions of 26 December](../meetings/2026-12-26/decisions.md), keep their IDs and leave them Draft. PR 2 changes AGENT-1 and 2, PR 3 changes AGENT-4, 8 and 11 and TEAM-5, PR 4 changes WORK-5, PR 6 changes AGENT-9, 10 and 12, PR 8 changes AGENT-2 and 7, PR 9 changes DEC-1, 4, 5, 7 and 8, PR 10 and 11 change SKILL-1 to 3, and PR 12 changes LINK-9 and 10. Leave earlier meeting notes as they are.
- [ ] Turn the finished part of this plan into a description in [architecture](README.md). Update [agent runs](agent-runs.md), [direction](../DIRECTION.md), `README.md`, `AGENTS.md`, `.env.example` and the feature map of verify-runhall.
- [ ] Render the diagrams, check links and rerun the affected verification. Attach the results.
