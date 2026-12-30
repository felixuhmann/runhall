# How agent products handle schedules, and who builds the steps

Desk research, 29 December 2026, for the [plan of routines](../architecture/routines.md). Twelve open-source agent products and seven workflow builders were read in their code. Twenty-one hosted products were read in their documentation, changelogs and forums.

**How far to trust it.** Nothing was installed or tried, and nobody was interviewed. What a hosted product does is what its maker says. A post in a forum or an issue shows what can go wrong, not how often. Several numbers come from companies that sell the answer, and are marked.

**About the name.** “Rockbot” was taken to mean Grok Bot of xAI. Both Grok Bot and Hermes call the feature **Routines**.

## The short answer

- **Nearly all have the same core**: a sentence in the chat becomes a schedule, each run starts fresh with its instructions, and an agent decides whether there is something to say.
- **None of the twelve open-source agent products has an editor where people drag steps together.** Trinity and Agent Swarm draw a picture for reading. T3 Code has steps as code that an agent writes.
- **Agents can build workflows for n8n**, and they do it best as text that n8n checks and draws. The picture has become the place to read and check.
- **The complaints are about nights without a person**: an approval nobody answers, a schedule that died unnoticed, a green check over a failed run, and money spent on “nothing new”.

## Leading products

|                         | Grok Bot                                                                                                                     | Hermes                                                   | OpenClaw                           | Claude                                                                                             | ChatGPT                                                                                      | Dust                                                                                                                               |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **Made by**             | Chat only, also for a change of the time ([1](https://docs.x.ai/grok-bot/skills-routines-and-automations))                   | Chat, form, templates                                    | Chat, form                         | Chat or form ([5](https://claude.com/docs/cowork/scheduled-tasks))                                 | Chat or form ([8](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt))  | Words, or chat ([10](https://docs.dust.tt/docs/user-documentation/agents/triggers))                                                |
| **Agent makes its own** | Suggests, a person adds it ([2](https://docs.grok.com/grok-bot/initiative))                                                  | Yes. The more it can do outside, the clearer the consent | Yes, and inside a run only its own | Yes, with a card                                                                                   | Yes, in chat                                                                                 | Yes, and it can come back once to the same conversation ([11](https://docs.dust.tt/docs/user-documentation/agents/tools/wake-ups)) |
| **Starts**              | Time, about ten apps, webhook, a page that changes ([3](https://docs.grok.com/grok-bot/routine-triggers))                    | Time, webhook, a changed page or script                  | Time, events, mail, a condition    | Time, API, GitHub ([6](https://code.claude.com/docs/en/routines))                                  | Time, Gmail, Slack, GitHub                                                                   | Time, webhooks                                                                                                                     |
| **Shortest interval**   | 5 minutes                                                                                                                    | 1 minute                                                 | –                                  | 1 hour in the cloud                                                                                | 1 hour                                                                                       | 1 hour                                                                                                                             |
| **After downtime**      | Can start late, no rule given                                                                                                | One run for all missed ones                              | Catches up, five at once           | One run on the desktop, up to 7 days back                                                          | –                                                                                            | Nothing is replayed after a budget stop                                                                                            |
| **Nobody approves**     | The card expires after 30 minutes, the step is not done ([4](https://docs.grok.com/grok-bot/approvals-security-and-privacy)) | Refused at once                                          | Waits                              | In Cowork declined after 2 hours, the rest goes on ([7](https://claude.com/docs/cowork/changelog)) | Waits                                                                                        | –                                                                                                                                  |
| **Nothing to say**      | The instruction decides                                                                                                      | The agent answers `[SILENT]`                             | The agent answers `NO_REPLY`       | The instruction decides                                                                            | The list shows runs with findings ([9](https://developers.openai.com/codex/app/automations)) | –                                                                                                                                  |
| **Its person leaves**   | Personal ones pause                                                                                                          | One user                                                 | Access is checked at each run      | Belongs to one person                                                                              | Team tasks run as a team account                                                             | Goes on, and stops when nobody reads it                                                                                            |

Hermes and OpenClaw were read in their code ([Hermes](https://github.com/NousResearch/hermes-agent/tree/a892beb8c6cd46b828145f73bc1285ed9da787e2/cron), [OpenClaw](https://github.com/openclaw/openclaw/tree/daad033e3eb2da7194343e405f07fffb4e10eee9/src/cron)). “–” means that nothing was found.

**The others in a line each**

- [Paperclip](https://github.com/paperclipai/paperclip/tree/2185f90634dc7daf457dfa9a23fa6ac84d37a45f): each run is a new issue. [Trinity](https://github.com/Abilityai/trinity/tree/fdab42e5ffce07806794ef722171d50cb663a1e5): a check before the model, and a record of each skipped time. [Agent Swarm](https://github.com/desplega-ai/agent-swarm/tree/40d602fbbe7f45e6f512f6509d195911c4b60c23): pauses after five failures.
- [agentes-chat](https://github.com/agentes-chat/agentes-chat/tree/77fc197e3805d90cd3a5db7d7aa617fad1c2559d) is closest to Runhall: a run that waits for a person gives way to the next one, more than 12 hours late counts as missed, 15 minutes is the shortest interval, and a run makes no schedules.
- [QM](https://github.com/yc-software/qm/tree/597fd6343fa5fa1be88448f4f182f04978b76ce1) and [Flux](https://github.com/ColdPhase/flux/tree/9c1b57c637ed32d0bc1f6f0ba2d737609787367e) use pg-boss as we do. Both claim a time in their own table first.
- [Kortix](https://github.com/kortix-ai/CompanyOS/tree/2686b603d94f774ecfc51605f4650174a63766f2) tests a schedule before it goes live. [T3 Code](https://github.com/pingdotgg/t3code/tree/0128948f40c42a583716cf30417106427af78ba9), [Rowboat](https://github.com/rowboatlabs/rowboat/tree/1b74f821b5c71527cfe389428d1a946ffbef8cfc) and [TeamBot](https://github.com/NastyRunner13/teambot/tree/a4d8a7dd3b3df1a7123f810ca2f8c5b249e412ce) run it as one more thread or note.
- [Notion](https://www.notion.com/help/custom-agents-sharing-and-permissions): the agent has access of its own and stops seven days after it lost its owner. [Lindy](https://docs.lindy.ai/teammate/routines) and [Viktor](https://viktor.com/docs/scheduled-tasks): a trial that reads for real and sends nothing. Viktor also slows down when nobody reads the results.
- [Linear](https://linear.app/docs/automations), [Cursor](https://cursor.com/blog/automations), [Gemini](https://support.google.com/gemini/answer/16316416), [Copilot](https://learn.microsoft.com/en-us/copilot/manage/scheduled-prompts), [Slackbot](https://slack.com/help/articles/56644676445715-Automate-recurring-tasks-with-Slackbot), [Perplexity](https://www.perplexity.ai/help-center/en/articles/11521526-perplexity-tasks), [Gumloop](https://docs.gumloop.com/core-concepts/agent_triggers), [Manus](https://manus.im/docs/automations), [Tasklet](https://tasklet.ai/learn/guide), [Conductor](https://www.conductor.build/changelog/0.85.0-sections-routines-and-a-new-model-picker), [Relevance](https://relevanceai.com/docs/build/agents/build-your-agent/agent-triggers/scheduled-triggers), [HubSpot](https://knowledge.hubspot.com/workflows/set-a-schedule-to-automatically-trigger-agent-hub-workflows), [Attio](https://attio.com/help/reference/automations/workflows/workflows-block-library) and [Zapier](https://docs.zapier.com/zaps/what-is-a-zap) complete the list.

## Grok Bot and Hermes in detail

The founder chose these two as the models for Runhall.

```mermaid
flowchart LR
    subgraph G[Grok Bot]
        G1[Ask in the chat] --> G2[Created routine] --> G3[Runs in a chat of its own] --> G4[Message, or quiet]
    end
    subgraph H[Hermes]
        H1[Ask, or fill in a form] --> H2[Card, if it does more than report] --> H3[Fresh session] --> H4[Result, or silent]
    end
```

**Grok Bot**

- **A skill says how, a routine says when.** The makers advise to do a task once, save it as a skill, test it, and then make it a routine ([docs](https://docs.x.ai/grok-bot/skills-routines-and-automations)). Routines began as a side setting and [moved into the main view](https://x.ai/news/designing-grok-bot) when they turned out to be central.
- **One belongs to one bot.** It has a name, an instruction, up to eight starts and a switch. The bot rewrites the request into the instruction and checks the apps it needs. A small line **Created routine** or **Updated routine** with the name stays in the chat. **Edit** puts “Edit your routine: …” into the message box.
- **Test does the real work.** A new routine waits for its next time.
- **It speaks through one tool.** Each run ends with the question whether anything is worth saying, and [quiet is allowed](https://www.builder.io/blog/grokbot-review).
- **It has ideas but does not act on them.** The main bot looks for work it could take over and shows **Suggested routine** with Add and Dismiss ([docs](https://docs.grok.com/grok-bot/initiative)).
- **In a team** a routine is for **Only me** or **Everyone with access**. Each person answers [their own cards](https://docs.grok.com/grok-bot/team-bots).
- **It pauses what goes nowhere**, such as a page that stays blocked or a day without anything to read, and [says why](https://swarm.school/guides/grok-bot-routine-not-running/). Signed-out apps are asked for once a day.
- **What people miss**: a list of past runs on the desktop, one place for approvals, and punctuality. One reviewer saw runs [12 to 80 minutes late](https://www.builder.io/blog/grokbot-review). Its own team advises [an hour as the shortest interval](https://x.com/poteto/status/2116580481236115933) and warns that [long chats make each run dearer](https://x.com/poteto/status/2091368467060662497).

**Hermes** (code at the commit linked above)

- **One tool with a long description.** Use it for what a person would want again. Prefer once or a few runs, waking hours and the rarest time that helps. List first, change instead of adding a similar one, never try a declined one again.
- **Consent follows from the job.** Asked for and only reporting: saved, with undo. An idea of the agent: one card at the end that holds nothing up. Anything that sends or writes: a card each time. Runhall does not need the last one, because its tools ask in each run.
- **It offers after a finished task**, at most once in a chat, through a hidden question to the model.
- **Late is not lost.** One run for all missed times, **Missed** in the history, and never the same time twice. A failure is told once and then again after six hours.
- **The new page of December** has the groups Needs attention, Scheduled, Paused and Finished, a form with a sentence that reads the time back, examples, **Create in chat**, and a history with outcomes. People say they [found leftovers that silently used tokens](https://www.reddit.com/r/hermesagent/comments/1yfzyf7/redesigned_desktop_web_app_thoughts). Its first version marked healthy routines [as overdue](https://github.com/NousResearch/hermes-agent/issues/163051), because the page read another store than the runner wrote. In Runhall both are the same row.

## Instructions, or steps?

```mermaid
flowchart LR
    A[Only instructions] --- B[Steps as text, drawn as a picture] --- C[A canvas to draw on]
    A -.- A1[Grok Bot, Claude, ChatGPT, Notion, Hermes, Lindy]
    B -.- B1[Zapier since December, n8n for agents, Sim, T3 Code]
    C -.- C1[n8n for people, Attio, Gumloop]
```

- **Canvases were given up.** OpenAI’s Agent Builder closed on [30 November 2026](https://developers.openai.com/api/docs/deprecations) and Flowise [on 31 August](https://news.ycombinator.com/item?id=49176920). Relevance calls its flow builder legacy. Attio went the other way and [rebuilt its canvas](https://attio.com/blog/orchestrate-revenue-agents) in June, for larger sales teams.
- **Fixed steps have not gone away.** An agent that wakes up only to look for work costs [2.1 times as much](https://zapier.com/ai/workflow-index/q3-2026-report) as a fixed check, and 8.3 times with fewer than 30 runs a month (numbers of Zapier, modelled). In [a test with 40 tickets](https://www.codewithseb.com/blog/ai-agent-vs-workflow) fixed steps made no mistake but passed on all ten unusual ones. The agent solved eight of the ten and got four of the 40 wrong.
- **What stays fixed without steps**: when it starts, whether anything changed, and which tools ask first. An agent does the rest, and a skill with a script does what must be the same each time.

## How agents build steps

This was the base of the first plan, which had steps. The founder then chose one instruction as in Grok Bot. It stays here for the day when steps come back.

| Product                                                                                                                                                                                       | What the agent writes                                                                                                              | What to learn from it                                                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| [n8n](https://docs.n8n.io/connect/workflow-sdk)                                                                                                                                               | A small TypeScript that is read and never run. Raw JSON was [“quite a big challenge for models”](https://claude.com/customers/n8n) | Check first, then draw. Agents never see positions                                         |
| [Zapier](https://zapier.com/blog/agent-built-zaps)                                                                                                                                            | Code, shown as a diagram. Its trial [sends real emails](https://docs.zapier.com/zaps/get-started-with-zaps)                        | A sentence about the purpose that every change is held against. A trial that sends nothing |
| [Sim](https://docs.sim.ai/workflows/code)                                                                                                                                                     | A text form of the same picture                                                                                                    | A save says which version it has read                                                      |
| [Activepieces](https://github.com/activepieces/activepieces/tree/755c9d8e3a023f0eb1b8808c9abb61395ab30487)                                                                                    | One nested document, all at once                                                                                                   | Branches and loops contain their steps, so no line can be wrong                            |
| [Twenty](https://github.com/twentyhq/twenty/tree/f0176dbd6fa7175b607beb8fddd1495f8461c7df)                                                                                                    | One document, all at once                                                                                                          | Each mistake is answered with its place, a hint and what would be right                    |
| [Windmill](https://github.com/windmill-labs/windmill/tree/357407eaaf7ac11ccaea105027e84b5ef2f07f8c), [Dify](https://github.com/langgenius/dify/tree/f6318ec192409e14d4762f4ba55f0b70e003cc11) | JSON                                                                                                                               | Waiting for a person holds no worker                                                       |

**How well does it work?**

- In [one study](https://arxiv.org/html/2409.01392v1) of 2024 the same agent solved 45 % of simple tasks with JSON, 80 % with a list and 95 % with code. These were image workflows and older models.
- In [a test with 100 templates](https://www.021labs.ai/021-n8n) the best open model wrote 98 % valid workflows but only 31 % of the expected lines. **Valid does not mean right.**
- [One prompt, six breaks](https://community.n8n.io/t/i-asked-claude-for-an-n8n-lead-agent-in-one-prompt-it-imported-cleanly-then-broke-6-times/330960): everything was green while the mail went to `you@example.com`.

**Steps people use.** In [10,957 templates](https://pixtex.dev/research/anatomy-of-a-published-n8n-template) of n8n, code (54 %), setting values (53 %), HTTP (50 %) and conditions (45 %) lead, then agents (34 %), loops and waits (18 % each). Setting values and most code only glue data together, which an agent with tools does not need.

**Licences.** n8n’s licence does not allow using its code in a product like ours. React Flow and dagre are MIT. elkjs is under EPL or GPL and very large, so it is out.

## What goes wrong

| Problem                             | Seen at                                                                                                                                                                                                                                                                                  | Rule in the plan                                                    |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| **An approval blocks the night**    | A Claude task hung for 38 and 73 hours and ran 16.9 % of the time ([issue](https://github.com/anthropics/claude-code/issues/85820)). Too short is no better: expired cards of Grok Bot restarted a routine every ten minutes ([post](https://www.reddit.com/r/GrokBot/comments/1yhdmql)) | The card stays until the next run and then expires                  |
| **It died and nobody knew**         | An invoice reminder was dead for nine days, a client noticed ([post](https://www.reddit.com/r/AI_Agents/comments/1y0x7r1/)). 37 alerts went to a mailbox nobody opens ([post](https://www.reddit.com/r/AI_Agents/comments/1ys8mgj))                                                      | Runhall, not the agent, reports what did not run, in the inbox      |
| **A green check over nothing**      | “Succeeded” although it stopped at a prompt ([issue](https://github.com/anthropics/claude-code/issues/94642))                                                                                                                                                                            | Done, expired, skipped, missed and failed are different             |
| **Success that costs too much**     | 86 good runs in one night, about $525 ([Paperclip](https://github.com/paperclipai/paperclip/issues/26126))                                                                                                                                                                               | Budgets, at least 15 minutes, a look for changes without a model    |
| **Lost or doubled times**           | Moved on, then crashed: the day was lost ([Hermes](https://github.com/NousResearch/hermes-agent/issues/107485)). Longer than its interval: 42 times “missed”, never run ([Hermes](https://github.com/NousResearch/hermes-agent/issues/33315))                                            | Run, next time, thread and job in one transaction                   |
| **Clocks change**                   | A repeated hour took down three servers ([Trinity](https://github.com/Abilityai/trinity/issues/3940)). Claude got stuck in a skipped hour ([its maker](https://x.com/felixrieseberg/status/2030732166859198923)). No hosted product documents what it does                               | The next time is always later than the last. Whole years are tested |
| **Noise**                           | Each run is a thread even with nothing to report ([Codex](https://github.com/openai/codex/issues/28329))                                                                                                                                                                                 | Quiet runs stay in the history                                      |
| **A secret word for silence**       | `[SILENT]` and `NO_REPLY` leaked into chats or swallowed reports ([OpenClaw](https://github.com/openclaw/openclaw/issues/15847))                                                                                                                                                         | Telling someone is a tool. Not calling it is silence                |
| **A repeat where a wait was meant** | An agent made a schedule to look again later ([T3 Code](https://github.com/pingdotgg/t3code/issues/22362))                                                                                                                                                                               | A routine can run once and answer in the same thread                |
| **Sent twice**                      | A repeated step sent 49 emails again and showed success ([n8n](https://community.n8n.io/t/retry-re-sent-49-emails-that-had-already-gone-out-and-node-retry-on-fail-marked-it-as-success/327579))                                                                                         | Each email is one call, and unknown is never sent again             |

## Where the plan differs from the two

- **Cards do not run out after minutes.** Grok Bot gives 30 minutes, Hermes none. A small team reads its inbox once or twice a day, so a card lives until the next run.
- **Approvals are in the inbox** with all others, and past runs are on the page of the routine.
- **There is a form beside the chat**, as in Hermes. In Grok Bot moving 09:00 to 08:00 is a conversation.
- **A shared routine goes on when its owner leaves**, because it works as the agent.
- **No script instead of the model** as in Hermes. Looking for changes needs no model, and a skill can hold a script.
- **Events that apps send come later.** Both have them, and Runhall lacks a public address so far.
