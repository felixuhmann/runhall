# Redacted requirements notes

Paraphrased from the written design review and subsequent answers. The [decision summary](decisions.md#requirements-review) links to the catalog and records responsibilities.

## Confirmed direction

- Cover the full FigCraft prototype. No pilot subset was requested.
- Projects and Issues each live in the workspace sidebar. Creating a project automatically creates its editable Brain home. Existing pages can be linked.
- An issue may have a primary project, additional project links or no project.
- Sharing is the default. Private threads and per-page and per-agent restrictions are available from the beginning.
- A human starter or the designated owner of a recurring automation is the initial thread owner. Eligible members can assign themselves alongside other owners. All see the same unanswered requests. The first answer resolves one request for everyone.
- Reassignment carries open and future requests within shared threads. Personal subscriptions require Only me. No co-owner can join a private run. After confirmed stop the owner may share permitted results.
- A result can be worth reading without requiring a response.
- In Shared mode the MCP gateway must use company accounts, including for scheduled work. Neither the initiator nor the responder supplies a personal identity. Use an agent-specific account or a company default. Only private sessions may use a personal connection.
- Desktop means the full web experience in Electron on macOS first. Windows is a future option. Capture computer audio in the browser where available and provide it on desktop where necessary.
- Delete raw audio after successful transcription. Retry failed transcription for at most 24 hours. Pass the saved transcript to a meeting agent. Defer the exact action model and agent instructions.

## Remaining design decisions

| Question                                                                                                    | Affected requirements      |
| ----------------------------------------------------------------------------------------------------------- | -------------------------- |
| Which supported provider paths can share reviewed messages directly and which need a user-supplied summary? | MODEL-11, NFR-19           |
| Should reading a notice clear it only for the reader?                                                       | DEC-8                      |
| Which browser and macOS versions pass capture tests? Which transcription configurations satisfy deletion?   | MEET-12, MEET-13, MODEL-10 |
| When meeting design resumes, which commitments become issues and which stay separate actions?               | MEET-2, MEET-14, WORK-4    |

The independent shared copy, inherited company defaults and failure on a disconnected override are proposed details. The primary project grouping rule, exact start of the retry clock and technical thresholds remain proposals.
