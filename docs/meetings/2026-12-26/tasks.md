# Task threads

Implementation notes for [agents working together](../../architecture/README.md#agents-work-together). [WORK-5](../../requirements/work.md#work-5-delegate-with-an-agent-mention) stays Draft.

- The sender chooses a person or agent by ID. The agent gets the request to hand over the work, including the selected ID. It chooses the task text so that the other agent sees only what it needs.
- A task fixes the position of its final answer. The caller reads that event with its current roles, so losing a role before delivery withholds the text. Reading the latest event instead would let a later message change an answer.
- Stop takes the workspace lock before any run and follows open tasks in their own scopes in one transaction. This gives the person a definite answer when Stop returns. Its cost grows with the number of open descendants. Delivery stays on its own queue so the last commit always has a chance to see its siblings.
- One worker can lose its claim after saving a step. Each write and its receipt commit together. The next worker reads only unsettled calls. A replacement job on Continue has its own ID so an older job cannot take a newer claim.

## Stop and Continue on a row

A stream of hand-offs could take shared row locks ahead of a waiting Stop until its transaction timed out. A transaction advisory lock now queues work by workspace before the row lock. We kept the row lock because a direct update or foreign key check still needs to wait. Both locks last through the run change and its task update.

Continue on a row checks the same model and budget as Continue in the paused thread. The check runs inside the existing transaction. A second transaction could get stuck behind a waiting Stop that needs the first one to finish. Picking a replacement model requires access to the paused thread.

## Returning to the request

Eight hand-offs can run. The ninth waits for Continue before making a model request. When answers start a new run, it keeps the person and request that handed over the work, even if a different person has since asked another question. An agent stopping its own task hears about it once in the tool receipt. A person stopping a task still sends the caller a report. Deleting the caller stops all its open work.

Before PostgreSQL had statistics on a new workspace, a read of one run checked access to 89 threads. Each check of a public agent reads its roles. The policies for runs and events now look up one thread by its primary key. The thread still decides who may read it. For its own Shared threads, a public agent always has its own read roles, so it can skip that lookup.

To measure delivery, run `TASK_SPEED=1 pnpm run test:db apps/api/test/task-workers.db.test.ts --reporter=default`. The timer starts after three workers are ready. Forty requests arrive together, each with two separate calls in one step. Each child takes half a second at the scripted model. Timing ends when every result has arrived and all runs have finished.

## Ten tasks on a local model

On Qwen3 1.7B, eight short office jobs needed no hand-off and two asked for Finance by name. The first run sent one of those two, answered the other directly and got a balance wrong. After the prompt named the first action and asked for a check of the numbers, it sent both and got both totals right. It sent the lunch bill twice. The last prompt and receipt say to send the request once and end the answer when the task has an ID.

On the final pass the agent handed both Finance requests over exactly once and got both totals right. It did the other eight jobs itself on all three passes. This tests when the model delegates. The model still translated “see you tomorrow” poorly and looked for a tracking code in pages when it was already in the question.

To repeat with a local OpenAI-compatible endpoint, set `TASKS_ADDRESS` to its base URL including `/v1` and `TASKS_MODEL` to its model name. `TASKS_KEY_FILE` names a file with the key, if it needs one. Run `pnpm run test:db apps/api/test/ten-tasks.db.test.ts --reporter=default`. The test checks completion. Read the ten answers and task titles to judge the model.
