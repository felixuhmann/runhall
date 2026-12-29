# Agents on your own plan · 28 December 2026

The founder decided this while planning devices and personal plans, and approved building the [plan](../../architecture/devices.md) the same day. Where these decisions differ from [24](../2026-12-24/decisions.md) or [25 December](../2026-12-25/decisions.md), these apply. The stories change with the pull request that builds each part.

## MODEL

- **One signs in to the workspace, and the computer shows up as one’s device.** To confirm that it is the right computer, one enters a short code that the computer shows. The first idea was to have no code at all. The founder added it after reading the plan.
- Several places to run come first: the company server that exists, and a runner on one’s own computer. The macOS app comes later, because the web app is enough for now.
- The runner starts Claude Code or Codex, so that people can use their own plan. The agent stays a Runhall agent and works in its cloud computer.
- Work may wait while a laptop is closed. The same runner can run on an always-on computer.
- The login of a person never goes into the computer of an agent.
- Claude Code stays as close to the original as possible. It keeps its own instructions and tools, and Runhall adds its own. This replaces the first version of the plan, which switched its tools off.
- Codex and Claude Code behave exactly the same and stay as unmodified as possible. The founder rejected a design that let Codex work only in the cloud computer: “Please don’t do something different for Codex than for Claude.” Only what OpenAI asks for differs, such as the sign-in.
- So an agent can also work on the Mac when the person asks for it. It asks before it changes something or reads outside the folder of the thread. Choosing a project folder comes later.
- The thread keeps this work like that of every other tool: the call, the decision and the result, with long text cut and known secrets masked. The founder chose this over a single line for each action, knowing that parts of files reach the Runhall server.
- When an agent hands work to another one in an **Only me** thread, that uses the person’s plan too. Shared threads stay on the company’s API key.
- Interrupted runs and sharing a thread afterwards are part of this work.
- Everyone may use a personal plan with company content. The page with **Allow** says that the content goes to the person’s own provider account.
- A new **Only me** thread starts with the model or device that the person chose last for this agent.
- **Continue on company server** stays in the same thread.
- Claude Code on one’s own plan is merged without waiting for an answer from Anthropic. Anthropic has not confirmed that our reading of its rules is right. The [risks](../../architecture/devices.md) stay as the plan describes them.
- Your usage gets a view of one’s own plans with Cost, Tokens and Limits, like the usage screen of T3 Code. It counts only work in Runhall. ChatGPT shows no limits, because OpenAI does not tell apps about them, and links to its own page instead.
