---
name: verify-foundation
description: Check accounts, workspaces, isolation, teammates, permissions and the application shell. Use after changing any of them, or when adding a workspace table, endpoint or screen.
---

# Verify the foundation

Run `pnpm run stack` once per checkout, then the checks for what changed.

| Changed                                | Run                 | Proves                                                    |
| -------------------------------------- | ------------------- | --------------------------------------------------------- |
| Role rules in `packages/shared`        | `pnpm run verify`   | Who may do what                                           |
| Tables, policies or `inScope`          | `pnpm run test:db`  | One workspace cannot read or write another                |
| API services, repositories or contract | `pnpm run test:db`  | Access, joining, ownership, password resets and races     |
| Screens or routing                     | `pnpm run test:e2e` | The journeys in `e2e/foundation.spec.ts` in real Chromium |

## Adding to it

- A workspace table needs a row-level security policy, a grant and a case in `packages/db/src/isolation.db.test.ts`.
- A workspace endpoint goes through `enter()` in `apps/api/src/services/gate.ts`. Missing, foreign and revoked workspaces must give the same answer.
- A screen that acts on a workspace takes its ID from the URL, so two tabs can stay in two workspaces.
- Break the rule you added and watch its test fail before you trust it.

## By hand

`pnpm run dev` serves the app at `BASE_URL` in `.env`. Read its emails at `MAILPIT_URL`. Use one browser profile per person. The checks do not cover Safari, Firefox or a screen reader.
