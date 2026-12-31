---
name: verify-runhall
description: Launch a throwaway copy of the Runhall web app, drive it in a real browser as one or more people, and keep evidence. Use to prove or review any change to accounts, workspaces, members, permissions, models, emails or screens, and when adding a workspace table, endpoint or screen.
---

# Verify Runhall

Automated checks come first. Then drive what changed the way a person would, using the [feature map](features/README.md).

| Changed                                | Run                        | Proves                                                      |
| -------------------------------------- | -------------------------- | ----------------------------------------------------------- |
| Role rules in `packages/shared`        | `pnpm run verify`          | Who may do what                                             |
| Tables, policies or `inScope`          | `pnpm run test:db`         | One workspace cannot read or write another                  |
| API services, repositories or contract | `pnpm run test:db`         | Access, joining, ownership, password resets and races       |
| The worker, its queue or its steps     | `pnpm run test:crashes`    | 50 runs of 40 steps while workers are killed                |
| Screens or routing                     | `pnpm run test:e2e`        | The journeys in `e2e/` on a build, in real Chromium         |
| How issues are listed                  | `pnpm run test:speed`      | 5,000 issues open and change in time. Run nothing beside it |
| `apps/runner`                          | `pnpm run test:runner`     | Both harnesses, signing in, masking and limits              |
| `apps/runner`                          | `pnpm run test:db`         | Connecting, going offline, updating, turns, removing itself |
| `packages/computer` or `computer-*.ts` | `pnpm run test:computer`   | Sleep, updates, Stop, limits and removal in real Docker     |
| CSS or components                      | `pnpm run screens:compare` | Every screen looks as before, or which ones differ          |
| Texts, tools, routes or contracts      | `pnpm run verify`          | Nothing in `apps/api/test/pins` changed by accident         |

## Launch

Once per checkout, with Docker running:

```sh
pnpm install --frozen-lockfile && pnpm run db:generate && pnpm run stack
pnpm exec playwright install chromium
```

Then, from the repository root:

```sh
app() { node scripts/verify/app.ts "$@"; }
app up
```

`up` returns once the app answers. It prints the address, the scripted models, the stand-in for GitHub and the evidence folder. The app has its own ports and a new database that nobody has claimed, so it never touches the data behind `pnpm run dev`. It serves the working tree and reloads on edits. It can run beside `pnpm run dev` and `pnpm run test:e2e`. One throwaway copy runs per checkout, so use another worktree to run a second one.

The [scripted models](../../../apps/api/test/model-server.ts) are an endpoint in the OpenAI chat format with fixed replies, so nothing here needs a provider or a real key. This copy of the app may use them although they are on a private address. A [stand-in for GitHub](../../../apps/api/test/github-server.ts) answers the downloads of skills, so nothing here reaches the internet. `pnpm run test:db` and `pnpm run test:e2e` start their own.

## Doctor

`app doctor` changes nothing. It fails unless both ports belong to this run, a worker is running, and the API, its database, the test inbox, the scripted models and the stand-in for GitHub answer. `Sign-ups` shows `first` on an unclaimed installation, then `invited` or `open`. Run it whenever something looks off, and read `.local/verify/app.log`.

## Drive

Each person has their own browser, named by the first argument.

```sh
app as mira open /sign-in
app as mira fill "getByLabel('Email')" "mira@forma.example"
app as mira click "getByRole('button', { name: 'Sign in' })"
app see mira "Your workspaces"
app link mira@forma.example
```

- `as` passes any [Playwright CLI](https://playwright.dev) command through. List them with `pnpm exec playwright cli --help`. A path after `open`, `goto` or `tab-new` opens in the running app.
- `see <person> <text>` waits for text on the screen and fails if it never appears.
- `link <address> [n]` prints the first link in the newest email, once `n` have arrived. `mail` prints the whole email.
- Target controls by label or role and accessible name. `app as mira snapshot` shows what is on screen.
- `app as mira tab-new /workspaces` opens a second tab with the same sign-in.
- `app as mira open --browser=webkit` tries Safari’s engine after `pnpm exec playwright install webkit`.

## Evidence

`app proof mira members/removed` saves an accessibility snapshot and a screenshot under `.local/verify/evidence/members/`. Git ignores that folder.

- Go through the screens a person uses. Requests sent straight to the API are extra evidence for access rules, never a replacement.
- Capture the action and its result, then confirm the result from a second view, such as another person’s browser or a reload.
- For anything that sends email, read the email.
- For anything a person must not do, show the refusal and that nothing changed.

## Clean up

`app computer` puts the computer of an agent to sleep or loses it, as in [Computers](features/computers.md). `app runner` connects a pretend computer of a person, also with a scripted coding tool, as in [Your devices](features/devices.md).

`app down` closes these browsers, stops the servers and the scripted models, removes the computers of agents and of people and drops the database. The evidence stays. Emails stay in the test inbox, so use a new address for each run.

## Adding to the app

- A workspace table needs a row-level security policy, a grant and a case in `packages/db/src/isolation.db.test.ts`.
- A workspace endpoint goes through `enter()` in `apps/api/src/services/gate.ts`. Missing, foreign and revoked workspaces must give the same answer.
- A screen that acts on a workspace takes its ID from the URL, so two tabs can stay in two workspaces.
- Break the rule you added and watch its test fail before you trust it.
- A browser test fails when one of its pages throws or logs an error, or gets an answer with 500 or higher. One that causes this on purpose names it with `allowError` from `e2e/person.ts`.
- Add or update the feature’s file in the [map](features/README.md).
