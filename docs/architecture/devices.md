# MODEL-3, MODEL-6, MODEL-7, MODEL-8, MODEL-9, MODEL-11 · Agents on your own plan

**Approved by the founder on 28 December 2026, together with the [decisions](../meetings/2026-12-28/decisions.md). PR 1, [Your devices](README.md#your-devices), PR 2, [turns on a device](README.md#turns-on-a-device), PR 3, [Claude Code](README.md#claude-code-on-your-own-computer), PR 4, [waiting and limits](README.md#when-the-device-is-away), PRs 5a to 5c, [hand-offs](README.md#hand-offs-on-a-device), [looking back](README.md#looking-back-on-a-device), [messages while it works and pictures](README.md#turns-on-a-device) and [every tool](devices.md#what-still-differs), PR 6, [Codex](README.md#codex-on-your-own-computer), PR 7, [Share with workspace](README.md#share-after-a-private-run), and PR 8, [what your own plans did](README.md#what-your-own-plans-did), are built. The rest is not.**

```mermaid
flowchart LR
    U[You, in the web app] --> T{Who can see the thread?}
    T -->|Shared| M[Model of the company, paid by API key]
    T -->|Only me| C{Where does it think?}
    C -->|Company server| M
    C -->|Your device| R[Runner on your computer]:::new
    R --> H[Claude Code or Codex, on your plan]:::new
    M --> W[Runhall server: tools, approvals, history]
    H -->|Runhall’s tools| W
    H -->|its own tools, only when you ask| F[Your Mac]:::new
    F -.->|what it did| W
    W --> B[Computer of the agent, in Docker]
    W --> P[Pages, connected tools, other agents]
    classDef new stroke-width:3px,stroke-dasharray:6 4
```

Dashed boxes are new. Solid ones stay as they are.

**Change.** In an **Only me** thread, an agent can think with your own Claude or ChatGPT plan. A small program on your computer, the runner, starts Claude Code or Codex there. Both keep their own instructions and tools and get Runhall’s on top. The agent still does its work in its cloud computer, with the same tools, approvals and history. It touches your Mac only when you ask for that. Shared threads, agent versions, connected accounts and budgets are unchanged.

## What you see

```text
Your devices  (behind your picture, next to Your usage)

Mira’s MacBook          Online       Claude · Max plan     Codex · not signed in       [Disconnect]
                                     npx … runhall chatgpt <device>                     [Copy]
Office Mac mini         Offline since 09:12                                            [Disconnect]

Add a device:  npx --yes --package=https://runhall.example.com/api/runner/<version>.tgz
               runhall connect https://runhall.example.com                             [Copy]
```

```text
Model picker in the composer, Only me

OpenRouter              Opus
Mira’s MacBook · Claude Sonnet          Uses your Claude plan
Mira’s MacBook · Codex  Haiku
Office Mac mini         Offline. Work waits until it is back
```

```text
Thread, Only me

You     Update the offer on my Mac with the price from the Northstar page.
        Read page: Northstar offer
        On your Mac   Read offer.txt
        On your Mac   Change offer.txt      11,900 → 12,400 EUR      [Allow]  [Do not allow]
```

A device stands in the model picker like a provider. In a Shared thread the devices are not offered. The picker says who pays: your plan, your own API key or your cloud account. The row of a thread shows the device beside the icon of the model.

## Connecting a device

```mermaid
sequenceDiagram
    participant C as Your computer
    participant S as Runhall
    participant B as Your browser
    C->>S: runhall connect
    S-->>C: Link and confirmation code, valid for 10 minutes
    C->>B: Open the link, or print it
    Note over C: Shows the code, for example K7PM-4XQD
    Note over B: Sign in as usual
    B->>S: Choose the workspace, enter the code, press Allow
    S-->>C: Key for this device
    C->>S: Stay connected
    Note over B: The device shows as online
```

- You sign in and then enter the code that your computer shows. So you connect the computer in front of you, and not one behind a link that someone sent you. The code is never in the link, and the page names the computer.
- A code works once. After five wrong tries, the request ends and you run the command again.
- One connection is for one person in one workspace. Run the command again for another workspace.
- The runner starts with the computer and keeps it awake while an agent works. It runs on macOS and Linux, so an always-on Mac mini or your own server works the same way.
- You sign in to Claude Code yourself, as you always do. Every way to sign in works, also an API key. Runhall never sees or stores that login and never puts it into the computer of an agent.
- For Codex you run a second command on that computer. It opens a page there with **Continue with ChatGPT** and a box to agree to work while you are away. The login stays in the folder of the device.
- Before **Allow**, the page says that the thread also keeps what the coding tool reads and changes on this computer, on the server of this Runhall.

## One turn

```mermaid
sequenceDiagram
    participant W as Worker
    participant D as PostgreSQL
    participant A as API
    participant R as Runner
    participant H as Claude Code
    W->>D: Turn: instructions, history, tools
    A->>R: Turn, over the open connection
    R->>H: Start or resume the session
    H->>R: Call a tool
    R->>A: Call, numbered
    A->>D: Save once
    W->>D: Check rules, run it, save the result
    A->>R: Result
    R->>H: Result
    opt You asked for something on your Mac
        H->>R: Its own tool, ask if needed
        R->>A: What it did and the result
        A->>D: Save once, marked On your Mac
    end
    H->>R: Answer
    R->>A: Answer and tokens
    W->>D: Save the step, end the turn
```

**The device replaces only the request to the model.** The worker keeps the run, checks every call of a Runhall tool and saves each step in the same format as today. So Stop, approvals, receipts and hand-offs need no second version, and the company server can continue the same thread.

- The runner opens the only connection, outwards. It passes tools to Claude Code through an MCP server on its own computer. Runhall needs no public MCP address for this.
- Claude Code runs unmodified. It keeps its own instructions and tools, and Runhall’s instructions are appended. It gets one folder for each thread, and none of your settings, hooks or skills.
- Runhall’s tools load when they are needed, as Claude Code does with added tools by default. That keeps a request smaller.
- A call that needs approval answers at once that it waits. The turn ends, and the decision starts the next one, as today.
- The next turn resumes the same session if nothing happened in between. Otherwise it begins a new one from the history in Runhall.

### On your Mac

Claude’s own tools act on your Mac and not in the cloud computer. The instructions name both computers and say to use the Mac only when you ask for it.

| What Claude does with its own tools  | Asks you | Saved in the thread                             |
| ------------------------------------ | -------- | ----------------------------------------------- |
| Read in the folder of the thread     | No       | The call and its result                         |
| Read anywhere else                   | Yes      | The call, your decision and the result          |
| Run a command that changes something | Yes      | The command, your decision and its output       |
| Write or change a file               | Yes      | The change, your decision and whether it worked |

- These steps have the same format as every other step, and the mark **On your Mac**. There is no second kind of history.
- The runner masks keys that it recognizes. In what Claude does on the Mac it also masks what is named like a password, and cuts long text after 8 KB.
- **Allow** lets exactly this call through, once. A changed call asks again.
- If the runner stops in the middle of such a call, the thread shows its result as unknown and does not repeat it.
- The company server can read these steps when it continues the thread. It cannot reach the files on the Mac.

## When it stops

```mermaid
stateDiagram-v2
    state "Working on the device" as Working
    state "Waiting for the device" as Waiting
    state "Paused: plan used up or signed out" as Paused
    state "Working on the company server" as Server
    [*] --> Working
    Working --> Waiting: offline for a minute
    Waiting --> Working: back online, by itself
    Working --> Paused: limit or sign-in
    Paused --> Working: Continue
    Waiting --> Server: Continue on company server
    Paused --> Server: Continue on company server
    Working --> [*]: answered or stopped
    Server --> [*]: answered or stopped
```

- Waiting costs nothing and makes no inbox entry. A pause names the reason, and when the plan is available again.
- **Continue on company server** asks for a model first and says that the workspace pays and that the cost is not known yet. The thread stays Only me. It never happens by itself.
- Finished calls are not repeated. A device that comes back too late cannot write any more. A call whose result is unknown is shown as unknown, as today.
- If the plan switches to paid extra usage, the thread pauses at the first sign of it.

## Share with workspace

```mermaid
flowchart LR
    A[Only me thread, finished or stopped] --> B[Preview, leave out messages]:::new
    B --> C[Choose a public agent]:::new
    C --> D[One new Shared thread with a read-only copy]:::new
    D -->|first new message| E[Company model]
    A -.->|stays private, never syncs| A
    classDef new stroke-width:3px,stroke-dasharray:6 4
```

The copy holds the messages and their authors. It leaves out tool calls, files you did not choose, the note about you and links to pages the others cannot read. Nothing runs until someone writes.

## Implementation

Eight PRs against `main`, which was at `58d4d88f` for the first. No prerequisites outside this plan.

```mermaid
flowchart LR
    P1[1 Your devices] --> P2[2 Turns on a device] --> P3[3 Claude Code] --> P4[4 Waiting and limits] --> P5[5 Hand-offs and long threads]
    P3 --> P6[6 Codex]
    P7[7 Share with workspace]
    P6 --> P8[8 Your own plans in Your usage]
```

7 can run at the same time as the others in its own worktree.

| PR  | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Affected paths                                                                                                                                                                                                                                                                                                  |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Add the table `device` with row-level security, so that only its owner sees it. Add the request to connect, the confirmation code, **Allow**, the key (stored as a hash), the open connection with online and offline, and **Disconnect**. Add the runner as a package that the installation serves itself, so both always have the same version, and start it with the computer. Add **Your devices** to the account menu                                                                                                 | `packages/db/prisma`, `packages/shared/src/{contracts,endpoints}.ts`, `apps/runner` (new), `apps/api/src/controllers/routes.ts`, `services/devices.ts`, `repositories/device-records.ts` (new), `apps/web/src/{app.tsx,routes/devices.tsx}` (new), `components/account-frame.tsx`                               |
| 2   | Let a thread and a step name either a provider’s model or a device, harness and model. Add `turn` and `turn_part`. Split `nextRequest` where it calls `requestModel`, and send the turn to the device there. Refuse a device in a Shared thread, a device of someone else and a model it did not report. Show devices in the model picker. Test with a harness that follows a script. Nobody can choose a device until PR 3                                                                                                | `packages/db/prisma`, `packages/shared/src/contracts.ts`, `domain/run.ts`, `services/{runs,model-request,models,conversations}.ts`, `services/device-turns.ts` (new), `repositories/{run-records,picked-model}.ts`, `components/chat/{model-picker,new-thread,composer}.tsx`, `components/shell/thread-row.tsx` |
| 3   | Drive the installed Claude Code through Anthropic’s Agent SDK. Keep its instructions (`claude_code`) and tools and append Runhall’s instructions. Load Runhall’s tools when needed. Name Runhall with `CLAUDE_AGENT_SDK_CLIENT_APP`. Leave every way to sign in alone, and report who pays and the models. Send its permission questions to the thread. Save what it does on the Mac as steps, masked and cut. Show progress, resume sessions and stop. Pass the tool ID of Claude Code on, so a repeated call counts once | `apps/runner/src/{claude,tools,mac-steps}.ts` (new), `services/device-turns.ts`, `domain/run.ts`, `packages/shared/src/contracts.ts`, `components/chat/task-group.tsx`, `routes/devices.tsx`                                                                                                                    |
| 4   | **Built.** Add waiting for a device, the pauses for the limit and the sign-in, and **Continue on company server**                                                                                                                                                                                                                                                                                                                                                                                                          | `packages/shared/src/contracts.ts`, `services/{runs,conversations,devices}.ts`, `repositories/run-records.ts`, `lib/messages.ts`, `components/chat/{thread,task-group}.tsx`                                                                                                                                     |
| 5a  | **Built.** Tasks in an Only me thread take over the device, harness and model. Looking back uses the device too, never the company’s key                                                                                                                                                                                                                                                                                                                                                                                   | `services/{tasks,look-back,device-turns}.ts`, `services/tools/agents.ts`, `apps/runner/src/{claude,codex,harness}.ts`                                                                                                                                                                                           |
| 5b  | **Built.** Pass on messages written while it works, and pictures of the screen                                                                                                                                                                                                                                                                                                                                                                                                                                             | `services/{pictures,device-turns}.ts`, `apps/runner/src`                                                                                                                                                                                                                                                        |
| 5c  | **Built.** A thread on a device drafts skills, starts and wakes threads and answers its tasks like any other, as [decided on 29 December](../meetings/2026-12-29/decisions.md)                                                                                                                                                                                                                                                                                                                                             | `services/{drafts,device-turns}.ts`, `services/tools/{threads,agents}.ts`                                                                                                                                                                                                                                       |
| 6   | **Built.** Drive the installed Codex through `codex app-server`, as Claude Code is driven: its own instructions and tools, the same cards, history, Stop and resuming. Add Sign in with ChatGPT under the name Runhall, with a consent that names work in the background and one lasting ID for each device. Keep the login only on the device and renew it. Show **Using ChatGPT plan** and **Manage usage**                                                                                                              | `apps/runner/src/{codex,codex-items,app-server,chatgpt,chatgpt-sign-in}.ts` (new), `domain/mac.ts`, `routes/devices.tsx`, `components/chat-gpt.tsx` (new)                                                                                                                                                       |
| 7   | **Built.** Add **Share with workspace** with preview, omissions and a request ID, so that pressing twice makes one copy                                                                                                                                                                                                                                                                                                                                                                                                    | `packages/shared/src/{contracts,endpoints}.ts`, `services/sharing.ts` (new), `repositories/run-records.ts`, `domain/run.ts`, `components/chat/{thread-bar,share-dialog}.tsx`                                                                                                                                    |
| 8   | **Built.** Add **Your plans** to Your usage, with Cost, Tokens and Limits. The runner says what each turn used so far and what Claude Code says about the limits                                                                                                                                                                                                                                                                                                                                                           | `apps/runner/src/{usage,limits,claude,codex}.ts`, `services/{plan-usage,prices}.ts` (new), `repositories/plan-usage-records.ts` (new), `components/plan-{usage,chart,limits}.tsx` (new)                                                                                                                         |

Proposed names: `device`, `turn`, `turn_part`, `apps/runner`, `runhall connect`.

### Tried while planning

| Assumption                                                    | Result                                                                                                                                                                                                                               |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Claude Code on a Mac can work in a Docker container on a plan | Yes. With 2.1.358 it had only our tool, reported no API key and ran the command in Debian                                                                                                                                            |
| It can be driven through the SDK                              | Yes. A message sent during an 8-second call was followed, a second turn resumed the session, and each call carried an ID                                                                                                             |
| Real work of an agent counts to the plan                      | Yes, on 28 December with Opus and Sonnet, all 30 tools and Runhall’s instructions, both alone and appended to those of Claude Code. Claude reported no paid extra usage, which this account does not allow                           |
| Claude keeps the two computers apart                          | Yes, in six runs with its own tools on. It wrote and ran a script only with Runhall’s tools, which were stand-ins, and used the Mac only when asked                                                                                  |
| Claude asks before it touches the Mac                         | Yes. It asked before creating a file and before reading outside its folder, and did nothing after a no. Reading in its folder did not ask                                                                                            |
| All these tools fit into a request                            | Yes. The first request has about 15,600 tokens with only our tools, 32,900 with Claude’s too, and 22,100 when ours load on demand. Later requests came almost fully from the cache                                                   |
| Claude Code takes all our tools as they are                   | **No.** It silently dropped `tasks`, because its input is a choice between several forms. Wrapped in one object it was offered. PR 3 compares the offered tools with ours, and since PR 5 `tasks` has one flat input for every model |
| Codex works with our tools                                    | Yes, with 0.180.0 and a stand-in for the model, without an account. Its shell and its patches stay on                                                                                                                                |
| Codex asks before it touches the Mac                          | Yes, with a read-only sandbox. A command that names what it needs gets a card. One that does not fails, and nothing happens                                                                                                          |
| An installation can serve the runner itself                   | Yes. `npx` started a package from a local address                                                                                                                                                                                    |

PR 3 has shown three more: allowing a call on the Mac in a later turn, masking, and a key from a helper in the user’s own settings.

PR 4 has shown two more, with a runner whose process was stopped for five minutes and with a cut network: a turn that goes on after the sleep, and one receipt for each call.

**Not tried:** a runner and a server on two computers, a tool call of several minutes, a real lid, and Sign in with ChatGPT. That runs against a stand-in, and the founder tries it with an account.

**Risks.**

- **Anthropic’s rules.** Anthropic [allows](https://code.claude.com/docs/en/legal-and-compliance) people to sign in to the unmodified Claude Code themselves, but not a product that offers this login, passes it on or stores it. The same page tells developers to use API keys. We read the plan as allowed. Multica, Paperclip and T3 Code start Claude Code in a similar way, and that proves nothing. Anthropic has not confirmed our reading, and the founder decided to go ahead without waiting for an answer.
- **Parts of files from the Mac reach the Runhall server.** Only the person sees the thread, but whoever runs the server can open its database. Masking finds only known kinds of secrets.
- **A page or a website could tell Claude to read the Mac.** Reading outside the folder of the thread always asks, and so does every change.
- **OpenAI’s rules.** No request is needed. ChatGPT plan usage is [available to all open-source partners](https://developers.openai.com/siwc/quickstart), an app registers itself at the first sign-in, and T3 Code is one of the [listed examples](https://learn.chatgpt.com/docs/sign-in-with-chatgpt). We read “remotely hosted” as where the requests and the login are, because the [terms](https://openai.com/policies/sign-in-with-chatgpt-terms/) ask for a runtime that only this user controls. That is the runner. The [form](https://openai.com/form/sign-in-with-chatgpt-interest/) is for paid or hosted apps, so managed hosting would need it.
- **OpenAI’s DevKit cannot go into Runhall.** Its [license](https://github.com/openai/sign-in-with-chatgpt-devkit/blob/main/LICENSE) excludes use by or for a business. PR 6 has a sign-in of its own, written from the public documentation.
- **Anthropic can treat Runhall as a third-party app.** Then it asks for paid extra usage although the plan has room. The Hermes plugin also runs the unmodified Claude Code, and [people report this](https://github.com/NousResearch/hermes-official-plugins/issues/296) for it since November, on and off. The cause is not known. Anthropic’s [help page](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan) says that third-party apps still draw from the plan “for now”, so this can also change by decision. PR 3 names Runhall openly through the SDK, never pretends to be something else, and pauses with this reason. Anthropic has not confirmed our reading here either, and the founder decided to go ahead without waiting.
- **A plan may last shorter than expected.** Claude’s own tools make each request larger. How cached text counts towards a plan is not published. Someone [measured](https://github.com/anthropics/claude-code/issues/97074) that Claude Code uses about 1.8 times more of the 5-hour limit when a program drives it.
- **Company content goes to a personal plan.** The person’s own privacy settings with Anthropic or OpenAI apply then, not a contract of the company.
- **PR 2 changes how steps and threads are saved.** The migration converts no old rows.
- **PR 2 lets the API and the worker share a turn.** Only the current claim may write, and every part has a number, so sending it twice changes nothing.
- **Claude may ask once more than the limit on steps allows.** The last step of a run is a new turn without tools. If the step before it used Claude’s own tools, Claude goes on by itself, and its next request can go out before the stop arrives. Runhall uses nothing of that answer. We accept this.
- **Claude could pick the wrong computer.** The instructions name both. PR 3 repeats the runs above with the real computer.
- **The runner needs Node 22.13.** That is the first one with SQLite. That is fine for engineers. The macOS app can remove it later.

## What still differs

Everything else is the same as on the company server.

| On a device                                                                                                                                                                                                | Reason                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Only **Only me** threads run there                                                                                                                                                                         | A device and its plan belong to one person                                                               |
| The agent also has the tools of Claude Code or Codex, with cards for the computer                                                                                                                          | The coding tool stays as it is                                                                           |
| Work waits while the computer is away, and pauses when the plan refuses. A draft tries for about 100 seconds while the computer is away, and says at once when the plan refuses. Then it has **Try again** | A lid can be closed, and only its person decides what may cost more                                      |
| A task or a new thread takes over the device of its caller, not the model of its agent                                                                                                                     | It stays on the plan of the same person                                                                  |
| A look back has only the tools for skills                                                                                                                                                                  | It is a session of its own, so other tools would only make it longer                                     |
| With Codex, credits that someone bought can pay for a request without a question                                                                                                                           | OpenAI does not say when they pay                                                                        |
| Nothing is added to Spending                                                                                                                                                                               | A plan has no price for each request                                                                     |
| Work from an issue starts on the model of the agent                                                                                                                                                        | Whoever gives work there picks no model                                                                  |
| A message during the work, and with Codex each new picture of the screen, begins [a new turn](devices.md#what-a-new-turn-costs)                                                                            | Codex shows its model a picture only at the start of a turn, and a message then works the same with both |

### What a new turn costs

Measured on 29 December 2026 with ten `screen_act` calls in one thread, with the real Codex 0.180 and Claude Code against stand-ins that answer at once, on one Mac. Each picture had 77 KB.

| From one request of the model to the next | Codex, a new turn for each picture | Claude Code, one turn           | Codex, ten searches in one turn |
| ----------------------------------------- | ---------------------------------- | ------------------------------- | ------------------------------- |
| Time without the model                    | 0.7 to 1.0 s                       | 0.2 to 0.5 s                    | 0.2 to 0.4 s                    |
| Size of the request                       | 179 KB, then 184 KB after ten      | 138 KB, then 1,053 KB after ten | 79 KB, then 83 KB after ten     |
| Pictures in it                            | Only the newest                    | All since the turn began        | None                            |

- **Closing a turn came later and is not in the table.** The runner now [ends its own calls first](README.md#turns-on-a-device), which costs one message down and one up. With the Mac under heavy load, the time for a picture with Codex was 2.7 s with it and 2.0 s without, as the median of eight.
- **Starting Codex takes 0.3 to 0.4 s of that.** The rest is Runhall, which waits for the next request before the result goes down.
- **The provider can reuse the beginning, but not the history.** Codex tells its model the path of a folder that has a new name in every turn. The first 78,000 characters before it, with the instructions and tools, were the same in every request. That was 94 to 99% of the words here. The history and the picture come after it and are read anew each time, so a long thread pays for its whole history at each new turn. Within one turn of Codex, everything before the new call stays the same.
- **Each new turn has a new key for the cache of OpenAI.** From GPT-5.6 on, [OpenAI finds the cache without the key](https://developers.openai.com/api/docs/guides/prompt-caching). It can still count such a request as not cached. No real plan was used to measure that.
- **The coding tool loses its own memory of the turn.** The history from Runhall has the calls and results. It does not have what the model thought in between, and calls on the computer are masked and cut after 8 KB.
- **For Claude Code only a message has this price.** Its pictures stay in its session.

## Verification

Start each case with the baseline of the [verify-runhall](../../.agents/skills/verify-runhall/SKILL.md) skill: Mira owns the workspace, Ana is an admin and Sam a member. PR 1, 2, 4 and 5 use the scripted harness. PR 3 and 6 also need one run with a real plan.

| PR  | Case               | Action                                                                                     | Expected evidence                                                                                                                                   |
| --- | ------------------ | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Connect            | Sam runs the command, signs in, enters the code and presses **Allow**                      | The device is online for Sam. Mira and Ana see it nowhere, also through the API                                                                     |
| 1   | Old link           | Open the link after 10 minutes, and a used one again                                       | Both refused, and no device                                                                                                                         |
| 1   | Wrong code         | Open the link of one computer and enter the code of another. Then enter five wrong ones    | Refused each time. After the fifth, the right code is refused too, and there is no device                                                           |
| 1   | Disconnect         | Disconnect one of two devices, then remove Sam from the workspace                          | The first stops at once and the other stays. After removal, that one stops too                                                                      |
| 2   | Only for oneself   | Send a device in a Shared thread, and Sam’s device as Mira                                 | Both refused. No turn in the database                                                                                                               |
| 2   | Same work          | Search, write a page that needs approval, then allow it                                    | Same card, receipt and history as on the company server. The page is written once                                                                   |
| 2   | Crash              | Kill the worker after a call ran and before the device heard the result                    | The page exists once, and the thread goes on                                                                                                        |
| 2   | Company server     | Repeat a thread with the company’s model                                                   | Unchanged, with cost in Spending                                                                                                                    |
| 3   | Who pays           | Ask a real question on a plan, then again with `ANTHROPIC_API_KEY` set on the Mac          | The first uses the plan, and the picker says so. The second says that your own API key pays. Spending of the workspace stays the same               |
| 3   | Right computer     | Ask it to write a script and run it, without naming the Mac                                | The file is in the cloud computer and not on the Mac                                                                                                |
| 3   | Change on the Mac  | Ask it to change a file on the Mac. Refuse once, then allow                                | Unchanged after the refusal, changed once after **Allow**. The thread shows both, marked **On your Mac**                                            |
| 3   | Outside the folder | Ask it to read a file in the home folder, with its reading tool and with a command         | Both ask first                                                                                                                                      |
| 3   | Mask and cut       | Let it read a file with a test key and 20 KB of text                                       | The database and the logs hold neither the key nor more than 8 KB                                                                                   |
| 3   | Stop               | Press **Stop** during a command                                                            | The process on the Mac ends and nothing more is written                                                                                             |
| 4   | Lid closed         | Disconnect the network during a turn for five minutes                                      | **Waiting for Mira’s MacBook**, then it goes on by itself. Every call has one receipt                                                               |
| 4   | Too late           | Change a file on the Mac, continue on the company server, then bring the device back       | One answer, and the company model knows of the change. The late one is refused                                                                      |
| 4   | Limit              | Let the harness report a used up plan, and one with paid extra usage                       | Both pause. The first shows when it goes on. No request with the company’s key                                                                      |
| 4   | Third-party app    | Let the harness report “Third-party apps now draw from your extra usage”                   | The thread pauses and names this reason, not a used up plan. **Continue on company server** is offered                                              |
| 5a  | Hand-off           | An agent hands work to another one in an Only me thread                                    | Both use the device. Spending stays the same                                                                                                        |
| 5a  | Long thread        | Work for more than 10 steps, then wait                                                     | It looks back on the device. Spending stays the same                                                                                                |
| 5b  | New message        | Write while it works                                                                       | It follows the new message after the call under way, and repeats none                                                                               |
| 5b  | Picture            | Let the agent use its desktop, once with each coding tool                                  | Its model sees the newest screen with the result of the call                                                                                        |
| 5c  | Teach a task       | Record a task in a thread on a device, once with the device on and once off                | A draft without cost in Spending. With the device off it says so, and **Try again** writes it later                                                 |
| 5c  | Another thread     | An agent on the device starts a thread, and later wakes a task there                       | Both run on the device. After the plan refused, neither does                                                                                        |
| 6   | Codex              | Repeat the cases of PR 3 and ask it to use `apply_patch`                                   | Same results. The file on the Mac is changed after **Allow** and not before                                                                         |
| 6   | ChatGPT plan       | Sign in, work past the renewal of the login, then turn the plan off for Runhall in ChatGPT | ChatGPT lists Runhall with its usage. The thread goes on after the renewal. Then it pauses with the reason. No token is in the database or the logs |
| 7   | Share once         | Share, leave out one message and press twice                                               | One Shared thread without that message. The original stays private and unchanged                                                                    |
| 7   | Not yet            | Share while it runs, waits or is paused                                                    | Not offered, and the API refuses                                                                                                                    |
| 8   | Right numbers      | Work on a plan, press **Stop** once, and compare with what Claude Code says itself         | Same tokens for each model. Nothing in Spending                                                                                                     |
| 8   | Only for oneself   | Open the view as the owner, an admin and another member                                    | They see only their own                                                                                                                             |

- [ ] Run `pnpm run catalog`, `pnpm run verify`, `pnpm run test:db` and `pnpm run test:e2e` in every PR.
- [ ] Run `pnpm run test:crashes` in 2, 4 and 5 and `pnpm run test:computer` in 3 and 5.
- [ ] Drive each changed screen with verify-runhall, also at 1024 and 390 pixels. Attach pictures, and a recording of the lid case.

## Decided in the review

| Question                                                     | Answer of the founder                                                                                                 |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| May everyone use a personal plan with company content?       | Yes. **Allow** says that the content goes to the person’s own provider account. A switch for the owner can come later |
| Which model does a new Only me thread start with?            | The last one you chose for this agent, also a device. Today it is the agent’s model                                   |
| What does the thread keep of the work on your Mac?           | The same as of other tools: the call, the decision and the result, masked and cut. Not only one line                  |
| Does **Continue on company server** stay in the same thread? | Yes, because it stays Only me. MODEL-8 asks for a new private run, and this is one                                    |

**Left out of the view of one’s own plans:** resets that one can buy, own prices, a widget for the phone, use of the plan outside Runhall, what Claude Code asks beside the work, such as for its own compaction, the higher rates for very long contexts, cost and tokens by type for each day, details for each model, how many sessions there were, filters by provider and computer, days in local time, and which model answered when Codex changes it more than once in a turn. Codex names only the first change, so the rest of the turn counts under that model.

**Left out, for later:** the macOS app and recording computer audio, choosing a project folder on your Mac, Gemini through Antigravity, using Runhall’s tools from your own Claude Code or Codex ([LINK-8](../requirements/integrations.md#link-8-connect-a-local-harness-to-the-workspace-gateway)), Windows, and managed hosting ([MODEL-5](../requirements/providers.md#model-5-offer-managed-hosting)). “Runhall Cloud” as a place for a single thread goes away. Managed hosting means that we run the whole installation, and devices connect to it in the same way.

## Final step · Update and verify documentation

Every PR ends with this list.

- [ ] Compare the diff and what you saw with all documentation. Search for `pair`, `companion`, `Runhall Cloud`, `execution environment`, `personal subscription`, `paired Mac` and `MacBook`.
- [x] PR 1: [MODEL-6](../requirements/providers.md#model-6-pair-an-execution-environment) keeps its ID. One signs in first, and the code only confirms the computer. Update Execution environments in the [architecture](README.md#execution-environments), the setup in the root README, [PROTOTYPE](../PROTOTYPE.md) and the verification file `accounts`, with a new one for devices.
- [x] PR 3: “Claude Code on your own computer” in the architecture replaces “on the paired Mac”. The setup in the root README and the verification file `devices`.
- [ ] PRs 2 to 5 (done): MODEL-3, MODEL-7, MODEL-8 and MODEL-9, [agent runs](agent-runs.md), “Shared thread state” in the architecture, [DIRECTION](../DIRECTION.md), [NON_FUNCTIONAL](../NON_FUNCTIONAL.md) and the verification files `agents`, `conversations`, `models` and `spending`.
- [x] PR 6: “Codex on your own computer” in the architecture replaces “on the paired Mac”. The [notes on Codex](../research/t3-codex.md), the setup in the root README and the verification file `devices`.
- [x] PR 7: [MODEL-11](../requirements/providers.md#model-11-share-a-finished-private-conversation), “Share after a private run” in the architecture and the verification file `conversations`.
- [x] PR 8: “What your own plans did” in the architecture, [MODEL-2](../requirements/providers.md#model-2-account-for-usage) and the verification files `spending` and `devices`.
- [ ] Leave older notes and the wireframes as they are. Acceptance criteria stay Draft until the founder approves them.
- [ ] Render changed diagrams, run the link check in `pnpm run verify`, replay the changed verification files and attach the results.
