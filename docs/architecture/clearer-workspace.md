# AGENT-6, AGENT-9, AGENT-16, LINK-5, LINK-10, SKILL-1, MODEL-2 · A clearer workspace

**Approved by the founder on 27 December 2026, together with the [decisions](../meetings/2026-12-27/decisions.md). The table of pull requests marks what is built.**

```mermaid
flowchart LR
    subgraph L[Left panel]
        A[All agents]
        B[Your agents, always listed]:::new
    end
    subgraph M[Middle]
        E[Empty until a thread is chosen]:::new
        T[The chosen thread, with a button to its agent]:::new
        C[Chat with one agent]
        P[Computer: resize or full screen]:::new
    end
    subgraph R[Right sidebar]
        X[Open threads of all agents]:::new
        Y[Threads of this agent]:::new
    end
    A --> E
    E --- X
    X -->|choose a thread| T
    T -->|Open agent| C
    B --> C
    C --- Y
    C --> P
    classDef new stroke-width:3px,stroke-dasharray:6 4
```

Dashed boxes are new. Solid ones stay as they are.

**Change.** Agents stand on the left and threads on the right, everywhere in Agents. Ask goes away. An MCP server, a skill or a whole plugin can belong to one agent. Budgets are set for each provider and for each person, and no longer for the workspace. Spending shows cost and tokens for each month by person and role, and everyone finds their own usage behind their picture. How threads work, snooze, settle and stay private is unchanged, and so are agent versions and approvals.

## Threads on the right

An active thread looks like one in T3 Code: three lines, no border, and a light surface on the open one.

```text
[face] Cleo                    2 h      agent                         time or state
Reply to Northstar                      name of the thread
(people) Ana               [icon]      who can see it, and owner     icon of the model
```

| Line   | Left                                                                            | Right                                                                                     |
| ------ | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Top    | Face and name of the agent                                                      | How long ago, or **Working**, **Waiting** or **Paused**. On hover, Snooze, Settle and `…` |
| Middle | Name of the thread, in larger and stronger type                                 |                                                                                           |
| Bottom | People icon and the owner’s name for a shared thread, or a lock and **Only me** | Only the icon of the model. Its name shows on hover and is read to screen readers         |

T3 Code shows the device at the bottom left. In Runhall every thread runs on the same server, so a device would say the same on every row. Who can see the thread takes that place. The device joins it once threads can [run elsewhere](../requirements/providers.md#model-9-choose-an-environment-for-a-thread).

- **Active** has no heading that closes. **Snoozed** and **Settled** stand below it, closed, with their counts. Their rows are one line, as in T3 Code.
- The row is the same on All agents and with one agent.

| Place in Agents     | Middle                                                                                      | Right                                                 |
| ------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| All agents          | Nothing but a short hint. The overview of agents is gone, because the left panel lists them | Threads of all agents together, newest activity first |
| A thread from there | The thread. The bar shows the agent and **Open agent**                                      | Still all agents, with this thread marked             |
| One agent           | A new message, or the chosen thread                                                         | Threads of this agent                                 |

**Open agent** keeps the thread open and changes the list on the right to that agent. Links from the inbox and the search lead to the agent, as now.

**What the overview did moves to the left panel.** **New agent** is a button at its top. The dot for a new version stays. Agents that someone can only change stand in a group of their own at the end and lead to their settings. Without any agent, the middle explains what one is and offers **New agent**.

**+** above the threads starts a message to the open agent. On All agents it asks which agent first. A button in the bar hides the sidebar, and the browser remembers that and the width. Opening the computer folds the sidebar and closing it brings the sidebar back. In windows narrower than 1024 pixels **Threads** in the bar opens it over the screen. On a phone, All agents opens on the threads, because the middle is empty.

## Bigger computer

The panel gets an edge to drag, and its width is remembered. **Full screen** fills the window with the same picture. **Take over** opens it that way at once, and **Hand back** closes it again.

The picture must stay the same element while its size changes. Moving it into a dialog would end the connection and could give control away. The browser’s own full screen is not used, because there Esc leaves it, while the person may need Esc on the computer. Pressing Esc twice still leads to **Hand back**.

## Without Ask

A private agent reads exactly the pages its person can read, so it already does what Ask did. Whoever wants one creates it with one instruction, such as “Answer from our pages and link them”.

- The area in the rail, **Ask the brain**, the entry in Search and every “thread without an agent” in the code go away. A thread then always has an agent.
- **Existing threads with Ask are deleted.** They have no agent to belong to.
- The default model stays, for new agents and for help with writing. **Ask AI** in a page and the tool rule **Ask** are different things and stay.

## MCP servers, skills and plugins

```mermaid
flowchart LR
    P[Plugin: a package] -->|brings| K[Skill: how to do a task]
    P -->|brings| S[MCP server: tools of another service]
    P & K & S --> E[For every agent]
    P & K & S --> O[For one agent only]:::new
    classDef new stroke-width:3px,stroke-dasharray:6 4
```

**Plugins are an open standard**, [Agent Plugins](https://agent-plugins.org). Companies such as Amazon, Google DeepMind, Microsoft, OpenAI and Vercel [steer it](https://vercel.com/changelog/agent-plugins-1-1-brings-portable-hooks-to-agents), and 14 products read it. Runhall already reads versions 1.0 and 1.1. A folder with a `plugin.json`, a zip or a GitHub link is enough, so a custom plugin needs no store.

**Connections** gets three entries: **MCP servers**, **Skills** and **Plugins**. Each opens with one sentence that says what it is. **Add plugin** is only under Plugins, which lists each plugin with the skills and servers it brought. “Tool server” becomes “MCP server” on the screens, in the code, in the addresses and in the database.

Adding any of the three asks who it is for. An agent’s settings have the same buttons under **Tools** and **Skills**, already set to that agent.

|                           | For every agent                                         | For one agent                                        |
| ------------------------- | ------------------------------------------------------- | ---------------------------------------------------- |
| Who adds and removes it   | As now: servers by owner and admins, skills by everyone | Everyone who can edit that agent                     |
| Who sees it               | Everyone in the workspace, as now                       | Whoever can use or edit that agent                   |
| Skills                    | Switched on for each agent or for all, as now           | Always on for this agent, like the skills it learned |
| Tools of a server         | Chosen in the agent’s settings, as now                  | The same, and kept in the agent’s version            |
| Account, public agent     | Its own, otherwise the workspace default, as now        | Its own. There is no workspace default               |
| Account, private agent    | That of the person using it, as now                     | The same                                             |
| When the agent is deleted | It stays                                                | It goes too, with its accounts                       |

A skill or the skills of a plugin can still be only **Mine**. They then work in all agents of that person, as now.

**Example.** Mira uploads her own plugin with a skill and the server Stripe only for her agent Payroll. Her agent Cleo cannot list, load or call any of it, even though both are hers. That is why the rule names the agent and not only the person. The same plugin for a second agent is added there again. A list of agents would save that, but would need rules for who may change the list.

**A plugin gets a record of its own**, with its name, source and agent. Skills and servers point to it. Before, a skill from GitHub did not say which plugin it came from, so there was nothing to list. Removing a plugin removes what it brought, after a question that names all of it. [Plugins](README.md#plugins) has the rules.

## Budgets and spending

```mermaid
sequenceDiagram
    participant W as Worker
    participant D as Database
    participant P as Provider
    W->>D: Room in the provider’s budget and in the person’s?
    alt Person used up
        W->>D: Pause and name the person
    else Provider used up
        W->>D: Pause and name the provider
    else Room in both, or no budget
        W->>P: Model request
        P-->>W: Answer, tokens and maybe the cost
        W->>D: Save the step and add to today
        Note over W,D: by person, agent, provider and model
    end
```

A provider is one connection under **Models**: an address with its key. It is what the bill comes from. Its budget caps the bill, and a person’s budget caps what one person can use of it. Work needs room in both. If both are used up, the reason names the person, because another provider would not help.

| Question                           | Rule                                                                                                                                                                                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Which budgets are there?           | One a month for each provider, like its bill, and one a week for each person. All are optional. **The workspace budget is removed**                                                                                                        |
| Who sets them?                     | The owner sets a provider’s budget on its card under Models. The owner and admins set a person’s budget under Members, also their own and the owner’s                                                                                      |
| What does a person’s budget cover? | Everything that counts for the person, with all agents and providers together                                                                                                                                                              |
| When do they start again?          | A person’s budget every Monday at 00:00 UTC, a provider’s on the first of the month at 00:00 UTC. What is left over is not carried on                                                                                                      |
| Dollars or tokens?                 | A provider: dollars if all its models report what they charge, and tokens otherwise. A person: whoever sets it chooses. In dollars, the dialog names the models that report no charge, because their use would not count                   |
| A provider is used up?             | Work on that provider pauses and says so. Everything else goes on. The person can pick a model of another provider and continue                                                                                                            |
| A person is used up?               | All work that counts for the person pauses, on every provider, and help with writing stops. It says to ask an admin. Everyone else goes on, also with the same agent. **Continue** works once the budget is raised or the next week begins |
| A budget per role?                 | No. Roles are for statistics only                                                                                                                                                                                                          |
| Whose spending is it?              | The person whose message started the work, also with a public agent, in its tasks and when it looks back. Help with writing counts for the writer                                                                                          |
| What is spending of a role?        | The sum of everyone who holds the role today                                                                                                                                                                                               |
| Who sees what?                     | Owner and admins see **Spending** and the budgets of everyone. Each person sees **Your usage** with their own budget                                                                                                                       |

**Example for both budgets.** Sam has $20 a week and has used $20 by Thursday. The provider still has $300 left. Sam’s agents pause, and a thread that Sam started with a shared agent pauses too. Ana goes on with the same agent. An admin raises Sam to $30, and Sam presses **Continue**. Without the raise, Sam can continue on Monday.

**Example for roles.** Ana holds Sales and Finance and spends $10. Both roles show $10, and the total still says $10. The page says that roles can overlap. People without a role stand under **No role**.

**Spending** is a page in Settings. It shows the month’s cost, its tokens in and out and what is left of each provider’s budget. One of the last 12 months can be picked. Bars show the last 12 months in cost or tokens. One filter picks a person or a role. Tables split the month by person, role, agent, provider and model. The table of people also shows each weekly budget and what is left of it this week, and it can be changed there. Tokens without a reported price stand beside the cost as “without a price” and never count as $0. Months are calendar months in UTC.

**Your usage** opens from the menu behind the person’s picture. It is the same page for one person: cost and tokens this month, the last 12 months and the split by agent, provider and model. Above it stands the person’s own budget, what is left of it this week and when it starts again, or **No limit**. When a provider is used up, the page says so, because that stops work too. The entry shows only inside a workspace, because usage belongs to one.

## Implementation

Nine PRs against `main` at `a11a3791`. No prerequisites outside this plan.

```mermaid
flowchart LR
    P1[1 Remove Ask] --> P2[2 Threads on the right] --> P3[3 Bigger computer]
    P1 --> P7[7 Provider budgets] --> P8[8 Budgets per person] --> P9[9 Spending and Your usage]
    P4[4 MCP servers and plugins] --> P5[5 Server for one agent] --> P6[6 Skill or plugin for one agent]
```

Three lines can run at the same time in separate worktrees: 1 to 3, 4 to 6, and 7 to 9 after 1.

| PR  | Change                                                                                                                                                                                                                                                                                                                                                                                                                        | Affected paths                                                                                                                                                                                                                                                                                 |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Built.** Delete Ask threads in a migration and make the agent of a thread and the agent version of a run required. Drop every branch for “no agent” in services, tools, inbox, search and screens. Rename `ask_model` to `default_model`, and `services/ask.ts`, `lib/ask.ts` to `conversations.ts`. Move the test helpers that ask without an agent to a private one                                                       | `packages/db/prisma`, `packages/shared/src/{contracts,endpoints}.ts`, `apps/api/src/{services,repositories,domain}`, `apps/web/src/{app.tsx,routes/ask.tsx,routes/models.tsx,components/search-menu.tsx,components/shell,components/chat}`, `apps/api/test`, `e2e/ask.spec.ts`                 |
| 2   | **Built.** `conversations` takes one agent or `null` for all, and each thread names its agent and model. Add the address `agents/threads/:conversationId` for a thread opened from All agents. Turn `sidebar-width.ts` and `resize-rail.tsx` into one edge for any panel. Add the threads sidebar with rows of three lines. Move **New agent** and the agents one can only change into the left panel and remove the overview | `repositories/thread-records.ts`, `services/threads.ts`, `app.tsx`, `routes/{shell,agents,agent}.tsx`, `components/shell/{app-sidebar,conversation-list}.tsx`, `components/shell/threads-sidebar.tsx` (new)                                                                                    |
| 3   | Reuse that edge for the computer. Add full screen by style on the same element, with the rest of the page `inert`. Fold the threads while the computer is open                                                                                                                                                                                                                                                                | `components/computer-panel.tsx`, `components/live-desktop.tsx`, `e2e/computers.spec.ts`                                                                                                                                                                                                        |
| 4   | **Built.** Rename tool server to MCP server everywhere, including the table, the types and the addresses. Add the table `plugin`, point skills and servers to it and drop the plugin fields they have now. Add the Plugins page with adding, updating and removing                                                                                                                                                            | `packages/db/prisma`, `packages/shared/src/{tool-contracts,skill-contracts,endpoints}.ts`, `services/{connections,skill-sources,skills}.ts`, `services/plugins.ts` (new), `routes/{tool-servers,skills,add-skill,agent-tools}.tsx`, `routes/plugins.tsx` (new), `components/skill-preview.tsx` |
| 5   | **Built.** Give a server an optional agent, with row-level security for seeing and changing it. `serversFor` leaves out servers of other agents, for settings, runs, skills that need a server and server skills. Refuse a workspace default for such a server                                                                                                                                                                | `packages/db/prisma`, `repositories/connection-records.ts`, `services/{connections,tool-accounts,agents}.ts`, `components/tool-sign-in.tsx`, `routes/agent-tools.tsx`                                                                                                                          |
| 6   | **Built.** Let editors add a skill or a plugin for one agent. A skill already can belong to a public agent that learned it. Allow this for private agents too, and for people who can edit the agent. `matches` compares only within the same owner. What a private agent learns stays **Mine**                                                                                                                               | `packages/db/prisma`, `repositories/skill-records.ts`, `services/{skills,plugins,learning}.ts`, `components/{skill-form,skill-preview}.tsx`, `routes/{add-skill,agent-settings,plugins}.tsx`                                                                                                   |
| 7   | **Built.** Move the budget to `model_connection` and drop the table `budget`. Save usage by day, person, agent, provider and model, because a week can lie in two months, with tokens in, out and without a price. Pass who and what to every `addUsage`. Check the provider’s budget in `openModel`, and let a paused thread pick another provider’s model                                                                   | `packages/db/prisma`, `repositories/{model-records,run-records}.ts`, `services/{models,runs,look-back,drafts,writing,conversations}.ts`, `routes/models.tsx`, `components/budget-dialog.tsx`, `lib/messages.ts`, `components/chat/{thread,task-group}.tsx`                                     |
| 8   | **Built.** Add an optional weekly amount in dollars or tokens in `person_budget`, checked against the days since Monday. Pass the person the work counts for to `openModel` and check both budgets there, with a reason of its own for each. Add **Set budget** to the menu of a person under Members, for owner and admins (`people.manage`). Send a budget only to them and to the person                                   | `packages/db/prisma`, `packages/shared/src/{contracts,endpoints}.ts`, `repositories/model-records.ts`, `services/{models,people,conversations,runs,look-back,drafts,writing}.ts`, `routes/members.tsx`, `components/budget-dialog.tsx`, `lib/messages.ts`                                      |
| 9   | **Built.** One endpoint for the numbers of a month and the last 12 months, with the filter, and one for the caller alone. A new action `spending.read` for owner and admins. Both pages from the same parts, with the chart component of shadcn, and the entry in the account menu                                                                                                                                            | `packages/shared/src/{access,contracts,endpoints}.ts`, `services/spending.ts` (new), `routes/spending.tsx` (new), `components/ui/chart.tsx` (new), `components/account-frame.tsx`, `components/shell/app-sidebar.tsx`                                                                          |

**Risks.**

- **PR 1 deletes data.** The count of deleted threads belongs in the PR text.
- **PR 2 reads all threads of a person at once.** `thread-records.ts` works out the place of every thread before it cuts the page. Measure it with 5,000 threads before building the screen.
- **PR 4 cannot place every old skill.** Servers and uploaded skills name their plugin and get a record. Skills that came from GitHub do not, so they stay as single skills until the plugin is added again.
- **PR 6 widens who writes skills of an agent.** The policies for `skill`, `skill_version` and `skill_file` change together, with a test for each kind of agent and person.
- **PR 7 removes the workspace budget and starts this month at zero.** Until the owner sets a budget for a provider, nothing limits spending, and the PR text says so. The migration carries no old budget, usage or reason of a pause over, so a database from before should be made anew. Usage has to outlive deleted agents and people who left. It refers to `actor`, which stays, and keeps the provider’s name.
- **PR 7 changes a row that others wait for.** One transaction still adds usage once, and last.
- **PR 8 can go slightly over.** The check comes before each request, as now, so agents of one person that work at the same time can each finish the request they are in.

## Verification

Start each case with the baseline of the [verify-runhall](../../.agents/skills/verify-runhall/SKILL.md) skill: Mira owns the workspace. Make Ana an admin and leave Sam a member.

| PR  | Case                     | Action                                                                                                                                               | Expected evidence                                                                                                                                                         |
| --- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Same answers without Ask | Ask the [thirty questions](../../apps/api/test/thirty-questions.db.test.ts) to a private agent with a real model                                     | 20 of 20 right links and no made-up link, as measured with Ask                                                                                                            |
| 1   | Nothing left             | Migrate a database with Ask threads, then open an old `/brain/ask` address                                                                           | No thread without an agent. The address shows the usual “not found”                                                                                                       |
| 2   | Agents never vanish      | Go from All agents to Cleo, a thread, its settings and back                                                                                          | The same list of agents on the left each time, and threads on the right                                                                                                   |
| 2   | All agents               | Open All agents, choose a thread of Cleo, then **Open agent**                                                                                        | First an empty middle. Then the thread, with all threads still on the right. Then the same thread with only Cleo’s threads                                                |
| 2   | Who can see it           | Mira has a shared and an **Only me** thread with Cleo. Sam has an **Only me** thread with Cleo                                                       | People icon and owner on the first, lock on the second. Sam’s appears in no list and no count of Mira                                                                     |
| 2   | Rows                     | Compare an active row with T3 Code at the same width                                                                                                 | Agent and time on top, name in the middle, audience and the icon of the model at the bottom, without its name. Long names are cut and never push the time or the icon out |
| 2   | Active, snoozed, settled | Snooze one and settle one from All agents, then **Undo**                                                                                             | The active list has no toggle. Both groups count right. Undo restores the row. A second person’s browser shows the same                                                   |
| 2   | Only settings            | Ana opens Agents, where Mira has a private agent that she did not share                                                                              | It stands in the group at the end and leads to its settings                                                                                                               |
| 2   | Many threads             | 5,000 threads across 20 agents                                                                                                                       | The first page comes within 300 ms at the 95th percentile, the limit that search has. `many-threads.db.test.ts` has no limit yet and gets this one                        |
| 3   | Control survives         | Take over, type, leave and enter full screen and drag the edge                                                                                       | One connection throughout, the text still there and **You have control** all the time                                                                                     |
| 3   | Keyboard                 | Press Esc once and then twice in full screen                                                                                                         | One Esc reaches the computer. Two lead to **Hand back**                                                                                                                   |
| 4   | Plugin                   | Add a plugin with one skill and one server from GitHub, then remove it                                                                               | It stands under Plugins with both, and each also in its own list. Removing names both and takes both away. No screen says “tool server”                                   |
| 5   | Only this agent          | Mira adds a server for Payroll and saves its tools. She then opens Cleo and sends its server ID in a direct request                                  | Payroll calls the tool. Cleo does not list it, and the request is refused                                                                                                 |
| 5   | A shared server          | Use a server for every agent from both                                                                                                               | Works as before, with the workspace default                                                                                                                               |
| 6   | Custom plugin            | Upload a zip with one skill and one server for Payroll, once as a private and once as a public agent                                                 | Payroll loads the skill and calls the tool. Cleo gets neither, also when asked by name. The plugin is marked with Payroll under Plugins                                   |
| 6   | Who may add              | Sam can use Payroll but not edit it, and sends the request to add a plugin                                                                           | Refused, and nothing is saved                                                                                                                                             |
| 6   | Learning                 | A private agent learns something                                                                                                                     | The skill is **Mine** of the person, as now                                                                                                                               |
| 7   | One provider runs out    | Give provider A a budget of $1 with $1 used, and B none                                                                                              | Work on A pauses and names A. Work on B goes on. The paused thread continues on a model of B                                                                              |
| 7   | No workspace budget      | Look for it under Models and in the database                                                                                                         | Gone. A provider without a budget never pauses for one                                                                                                                    |
| 7   | Crash                    | Kill the worker between the answer and saving, and after saving                                                                                      | Killed before saving, the amount is lost and the thread says “at least”, as now. Killed after saving, it is counted once                                                  |
| 8   | One person runs out      | Ana gives Sam $1 a week, with $1 used this week. Sam and Ana both write to the same shared agent, and Sam asks for help with writing                 | Sam’s thread pauses and says to ask an admin. The writing help says the same. Ana gets an answer                                                                          |
| 8   | Another model            | Sam picks a model of another provider in the paused thread                                                                                           | Still paused, with the same reason                                                                                                                                        |
| 8   | Raise it                 | Ana sets Sam to $5, then Sam presses **Continue**                                                                                                    | The thread goes on where it stopped                                                                                                                                       |
| 8   | A new week               | Sam uses the whole budget on Wednesday 30 December. Set the clock to Friday 1 January and then to Monday 4 January, and press **Continue** each time | Still refused on Friday, although the month is new. Goes on on Monday, with the whole budget again                                                                        |
| 8   | Both limits              | Sam has $10 left and the provider none                                                                                                               | Pauses and names the provider, not Sam’s budget                                                                                                                           |
| 8   | No budget                | Mira has none and uses more than Sam                                                                                                                 | Never pauses for a person’s budget                                                                                                                                        |
| 8   | Who may set it           | Sam sends the request to raise the own budget, and asks for Ana’s                                                                                    | Refused, and no amount of Ana is sent                                                                                                                                     |
| 9   | Overlapping roles        | Ana, in Sales and Finance, spends $10. Sam, without a role, spends $2                                                                                | Total $12, Sales $10, Finance $10, No role $2                                                                                                                             |
| 9   | Your usage               | Sam, with a budget of $20 a week, opens it from the picture                                                                                          | $2, $18 left and Sam’s agents, and no other person                                                                                                                        |
| 9   | Unknown price            | Use a model that reports no charge                                                                                                                   | Its tokens show as “without a price”. The cost does not change                                                                                                            |
| 9   | Access                   | Sam opens the address of Spending                                                                                                                    | “Not found”, and the API refuses                                                                                                                                          |

- [ ] Run `pnpm run catalog` and `pnpm run verify` in every PR.
- [ ] Run `pnpm run test:db` in all except 3, `pnpm run test:e2e` in all, `pnpm run test:crashes` in 1, 7 and 8 and `pnpm run test:computer` in 3, 5 and 6.
- [ ] Drive each changed screen with verify-runhall, also at 1024 and 390 pixels. Attach pictures before and after, and a recording of taking over in full screen.

## Decided in the first review

| Question                              | Answer of the founder                                                                       |
| ------------------------------------- | ------------------------------------------------------------------------------------------- |
| Delete the existing threads with Ask? | Yes                                                                                         |
| Budget for the workspace?             | No. Each provider has one, because that is what one pays                                    |
| Budget per person?                    | Yes, for a week, set by the owner or an admin. Everyone sees their own behind their picture |
| Who sees Spending?                    | Owner and admins                                                                            |
| Overview of agents in the middle?     | No. The left panel lists them                                                               |
| Plugins for one agent?                | Yes                                                                                         |

Left out: schedules, exporting numbers, budgets per role, one budget that applies to every new person, a price list for models that report none, a Working group like in T3 Code, and an Ask agent that is created for everyone. From plugins, hooks, servers that run as a local program and servers with fixed headers are still skipped, and the preview names each one.

## Final step · Update and verify documentation

Every PR ends with this list.

- [ ] Compare the diff and what you saw with all documentation. Search for `Ask`, `Ask the brain`, `tool server`, `tool-servers`, `connections/servers`, `Your conversations`, `overview`, `budget` and `ask_model`.
- [ ] PR 1: [ask.md](ask.md) stays as history with a note on top. Update Model connections, Questions on a worker, Conversations and the delivery order in the [architecture](README.md), [DIRECTION](../DIRECTION.md), [PROTOTYPE](../PROTOTYPE.md), `AGENTS.md`, the root README and the verification files `ask`, `pages`, `inbox`, `accounts` and `models`. [MEM-13](../requirements/company-brain.md#mem-13-ask-the-brain-in-conversation) keeps its ID and says that an agent now does this. MEM-15 and MEM-16 lose the entry in the sidebar.
- [ ] PRs 2 and 3: Screens, Agents, Owners and Computers in the architecture, [AGENT-6](../requirements/agents.md#agent-6-talk-to-a-company-agent), AGENT-8, AGENT-9 and AGENT-16, and the verification files `agents` and `computers`.
- [ ] PRs 4 to 6: Tool identity, Skills and Learning in the architecture, [LINK-5](../requirements/integrations.md#link-5-equip-agents-through-mcp), LINK-10, LINK-11 and [SKILL-1](../requirements/skills.md#skill-1-install-a-skill), and the verification files `connections` and `skills`.
- [ ] PRs 7 to 9: the budget rules in the architecture and [agent runs](agent-runs.md#tokens-and-money), [MODEL-2](../requirements/providers.md#model-2-account-for-usage), and the verification files `models`, `members` and `accounts`, with a new one for Spending.
- [ ] Leave older notes and the wireframes as they are. Acceptance criteria stay Draft until the founder approves them.
- [ ] Render changed diagrams, run the link check in `pnpm run verify`, replay the changed verification files and attach the results.
