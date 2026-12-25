# BOOK-4 · Release one seat per cancellation

```mermaid
flowchart TD
    A[Cancel booking] --> B{Class started?}
    B -->|Yes| C[Reject late cancellation]
    B -->|No| D{Already cancelled?}
    D -->|Yes| E[Return original confirmation]
    D -->|No| F[Cancel and release one seat atomically]
    F --> G[Return confirmation]
```

**Change** — Two taps on the same booking release one seat in total. Email delivery stays unchanged.

## Concurrent requests

```mermaid
sequenceDiagram
    participant A as First request
    participant S as Booking store
    participant B as Retry
    A->>S: Lock booking
    B->>S: Request the same lock
    Note over B,S: Retry waits for commit
    A->>S: Save cancellation and release one seat
    S-->>A: Commit and return confirmation
    S-->>B: Read cancelled booking
    Note over B: Reuse confirmation, no seat change
```

## Implementation

One PR against `main`. No prerequisite PRs.

| Order | Change                                                                              | Affected paths                           |
| ----- | ----------------------------------------------------------------------------------- | ---------------------------------------- |
| 1     | Keep the cutoff check first. Return the original result on retry.                   | `src/booking.ts`, `test/booking.test.ts` |
| 2     | Run the state check and seat release in one transaction through the existing store. | `src/api.ts`, `src/store.ts`             |
| 3     | Exercise simultaneous requests and a lost response against an isolated database.    | `test/cancellation.integration.ts` (new) |

## Verification

Start each case with three seats available and one active booking.

| Case               | Action                                                  | Expected evidence                            |
| ------------------ | ------------------------------------------------------- | -------------------------------------------- |
| First cancellation | Cancel before class                                     | Confirmation and four available seats        |
| Retry              | Drop the response after commit, then retry before class | Same confirmation ID and four seats          |
| Race               | Submit twice concurrently before class                  | Two matching confirmation IDs and four seats |
| Cutoff             | Cancel exactly at class start                           | Rejection and three seats                    |

- [ ] Run `pnpm check`, `pnpm verify` and the project's booking verification skill.
- [ ] Attach the retry recording and the final seat count for each case.

## Final step · Update and verify documentation

- [ ] Search the repository for cancellation rules, the endpoint and seat counts. Compare every reference with the verified behavior.
- [ ] Update the flow in `docs/requirements/booking.md` and the retry sequence in `docs/architecture/bookings.md`.
- [ ] Check the cancellation example in `README.md`, the API reference and the verifier's feature map. Correct any stale instructions in this PR.
- [ ] Render both diagrams, check links, replay the example and run `pnpm docs:check`. Rerun the affected verification and attach results. Keep the PR open until every discrepancy is resolved.
