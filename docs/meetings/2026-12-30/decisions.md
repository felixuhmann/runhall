# Routines · 30 December 2026

The founder read the plan of [routines](../../architecture/routines.md) and answered “build it”. That approves the plan. It ended with five questions that had a recommendation each, and the founder answered none of them separately. The recommendations apply until the founder says otherwise.

## RUN

- **Grok Bot is the main model for routines, and Hermes Agent the second.** This replaces the first plan, an editor for flows like n8n. The founder decided it on 29 December.
- An agent works by itself through routines. A routine has one agent, one instruction and one to eight ways to start. It has no steps and no canvas.

These five were recommended:

- One instruction is enough. [RUN-7](../../requirements/automation.md#run-7-see-and-change-routines) and [RUN-8](../../requirements/automation.md#run-8-look-back-at-the-runs-of-a-routine) have new words for it and stay drafts. Steps with conditions, drafts that one publishes, and a test with simulated writes are ideas for later.
- An approval of a routine waits until its next run. Then the card shows **Expired** and nothing is sent.
- An agent adds a routine at once when a person asks for it. Its own idea is a suggestion that a person has to add.
- Each run opens a new thread. A routine that runs once answers in the thread where someone asked for it.
- A time start repeats every 15 minutes at most.
