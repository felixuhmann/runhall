# The structure of the code

**Approved by the founder on 31 December 2026. The work is under way, and the [table below](code-structure.md#order-of-the-work) marks what is done.** What a person or an agent can do stays the same. Only the place and the shape of the code change. All files are in their new folders. [What still breaks a layer](code-structure.md#what-still-breaks-a-layer) is listed with the step that ends it.

The idea is the same everywhere: **a folder for each business area, and inside it one file for each layer, with the layer in the name of the file.** Whoever changes issues opens one folder and sees all of it.

```mermaid
flowchart TD
  subgraph api[API]
    app[app: wiring] --> edge[routes, jobs, tools]
    edge --> service[services]
    service --> repository[repositories]
    service --> client[clients]
    service --> pure[rules, schemas, text]
    repository --> pure
    client --> platform
    pure --> platform[platform: no business words]
  end
  subgraph web[Web app]
    start[app] --> screens --> components --> hooks --> parts --> data[api] --> model --> common[shared components, hooks, lib]
  end
  contract[packages/shared: one contract for each area]
  edge --> contract
  data --> contract
```

Arrows point down, and nothing imports upward.

## Why

We measured the API on 30 December, before the change.

| Question                      | Answer                                                                                                       | What follows                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| Do changes stay in one layer? | No. 202 of 215 commits that touch several API files change several layers, and 169 of these stay in one area | Folders by area, not by layer                    |
| Are the areas independent?    | No. 981 of 1,309 imports go to another area, and 21 of 22 areas are in one cycle                             | No sealed modules, no index files                |
| Are the layers clean?         | Yes. No two of 227 files import each other in a circle when the code runs                                    | Keep the rules of the layers, and check them     |
| Is there an order of areas?   | One: the agent runtime does not need the work of the company. 1 import goes against it                       | One direction between the two, and it is checked |

In the web app, 19 of its features are in one cycle. Sorting shared things into the right place shrinks it to 9, but an issue has a deal and a deal has issues, so it never gets to none. So features may use each other, but only the part that is meant for it. That is 28 % of their code.

## API

```
apps/api/src/
  index.ts worker.ts   the two programs
  app/                 wiring: the Hono app, the jobs, the list of agent tools, the runtime
  modules/<area>/      a flat list of areas
  database/            transactions, the scope of a workspace, the object with all repositories
  platform/            no business words: environment, problems, queue, mail, Docker, help for HTTP
```

An area has only the files it needs:

| File                    | Holds                                                                | Never has                   |
| ----------------------- | -------------------------------------------------------------------- | --------------------------- |
| `issues.routes.ts`      | The Hono instance of the area. Reads a request and calls one service | Rules, the database         |
| `issues.service.ts`     | What someone can do: load, decide, save                              | Zod, HTTP                   |
| `issues.rules.ts`       | Pure decisions                                                       | Waiting, a clock of its own |
| `issues.schemas.ts`     | Zod for stored JSON and for the input of tools                       | Anything that runs          |
| `issues.text.ts`        | Prompts and wording, pure                                            | Decisions                   |
| `issues.repository.ts`  | Prisma and SQL, always through `inScope`                             | Rules, other layers         |
| `issues.jobs.ts`        | Listeners of the queue                                               | Rules, the database         |
| `github.client.ts`      | One outside system, with the schemas of its answers                  | The database                |
| `tools/create-issue.ts` | One agent tool: its input, its plan, its definition                  | The database                |

The main file of a role has the name of the area. A further file has the name of its thing, such as `comments.service.ts`. The folders `domain`, `services`, `repositories`, `controllers` and `infra` go away.

- **Customers, deals, sales activity, sales fields and sales import are areas of their own.** As one area they would form a circle with issues and projects.
- **The agent runtime never imports a service of the company.** It is runs, threads, agents, skills, learning, connections, models, computers, devices, files, tools and routines. It learns of the tools of other areas in `app`.
- **Areas call each other directly.** A service calls the service of the other area and passes its `records`, so that both work in one transaction. Rules, schemas and text are open to all.
- **A function that takes `runtime` and `actor` opens one transaction. A function that takes `records` opens none.**
- **A repository belongs to the area whose tables it is about.** One that works in a workspace takes the transaction, and `database/records.ts` lists it. What runs before a workspace is known, such as signing in or the connection of a computer, takes the client, and `database/database.ts` lists it. These two are functions of their own, also in one file.
- There is no container for dependencies, no interface with one implementation, and no general create, read, update and delete.

## HTTP

Each area has its contract in `packages/shared`, with everything both sides need:

```ts
export const issues = {
  read: { method: "GET", path: "/api/workspaces/:workspaceId/issues/:number", param, response },
};
```

The API answers it with `issueRoutes.get(issues.read.path, defineHandler(issues.read)(…))`, which checks what comes in. `defineHandler` of Hono is experimental, so one file imports it and the rest imports that file. The web app calls `call(issues.read, { param: { … } })`. The types on both sides come from the contract.

## Runner

```
apps/runner/src/
  main.ts cli.ts   the program and its arguments
  commands/        connect, run, chatgpt, token
  connection/      pairing, the WebSocket, updates
  turns/           one turn as a coding tool sees it, and all of them
  masking/         takes keys out of what leaves the computer
  harnesses/       what both coding tools share, with claude/ and codex/ below it
  chatgpt/         signing in to ChatGPT. Its pages are in pages.ts, with hono/html
  device/          the folder of a device and starting with the computer
  system/          processes, and what the computer is
```

`system` is at the bottom and `commands` at the top. The two coding tools never import each other, and neither knows the connection. Both stay as they come and behave the same. Hono serves the pages for signing in.

## Web app

```
apps/web/src/
  app/             start, addresses, sidebar. May import everything
  features/<x>/
    screens/       one component for each address. Puts features together
    components/    what only this feature shows
    hooks/         state that only this feature has
    parts/         components and hooks that other features may use
    api/           queries and changes. The only place that talks to the server or its cache
    model/         plain TypeScript: rules, wording, addresses, sorting
  components/ hooks/ lib/   know no feature
```

- Imports go down this list, and may leave out a step.
- **Of another feature, only `parts`, `api` and `model` are open.** A screen may also use the components and hooks of others, because putting them together is its job. When something private is needed elsewhere, it moves to `parts`.
- A component may ask for data with a query. It never writes to the cache itself.
- Something is shared when two features use it, its name has no business word and it imports no feature.
- There are no index files, and no file called `utils`, `helpers` or `types`.

**CSS.** There are three files: `index.css` with the theme, `typeset.css` as shadcn ships it, and `content.css` for the text of pages and the editor, whose markup is not ours. Everything else is styled in a component. `components/ui` stays as shadcn ships it. What our screens repeat, such as the title of a page or a side section, becomes a building block in `components/common`.

## Shared

`packages/shared` has a folder for each area with its contracts, its `endpoints.ts`, and the few rules that both sides need. What all areas use is next to them, such as `primitives.ts` and `names.ts`. Repositories may import it, which they cannot today. That is why types from it get a second name in `domain`.

New packages are `diff` for the comparison of lines in the web app and `jose` for the ID token in the runner. The runner also gets Hono.

## How the rules are kept

`.fallowrc.json` gets a zone for each role, and `scripts/test/rules.ts` proves that a wrong import fails. Every file needs a zone, so a file like `issues/helpers.ts` fails too. `scripts/test/layers.ts` refuses a file of a feature that is in none of its six folders, which a zone cannot say. The zones of a part change in the commit that moves it.

### What still breaks a layer

`.fallow-baseline.json` lists the 13 imports that still break a layer, as pairs of files. It had 123 when the files had moved. `pnpm run layers` lets only these pass. Any other fails, also in the same file, and so does an entry whose import is gone. It prints how many entries are left, and a review looks at that number. No tool can compare them, because a file that moves counts as a new entry. After repairing one, take out its line, or let `pnpm exec fallow config baselines prune --only-analyses dead-code --dead-code-baseline .fallow-baseline.json` do it.

A new name from a file that is listed for it already does not fail, because an entry is a pair of files.

| Files                                                                                                       | Imports | Ends when                               | Step |
| ----------------------------------------------------------------------------------------------------------- | ------- | --------------------------------------- | ---- |
| `connections/{mcp,oauth}.client.ts`, `models/endpoint.client.ts`                                            | 4       | Clients get what they need as arguments | 7    |
| `computers/computer.client.ts`, `computers/tools/{browser-act,run-command}.ts`, `devices/sockets.routes.ts` | 5       | Tools and sockets go through a service  | 7    |
| `runs/pictures.service.ts`, `runs/instructions.text.ts`, `threads/tools/message-thread.ts`                  | 4       | Runs and threads are split              | 7    |

## What the tools check

A rule that a tool can check is not left to a review. On 31 December we tried nearly all rules of the tools we have, and a few rules of our own, on this code. The numbers are what they found in commit `68d97f21`. Rules that begin with `runhall/` are our own.

**After the move, before files are split**

All of these are on. The lint rules are in [scripts/lint](../../scripts/lint/config.ts), with a test for each of our own. `runhall/no-app-clock` is written and still off.

| Check                                                                                                  | Findings | Catches                                                                                                       |
| ------------------------------------------------------------------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------- |
| oxlint with the category `correctness`, more rules that know the types, and errors instead of warnings | 157      | The word "undefined" in a text, deprecated calls, conditions that are always true                             |
| React Doctor, Playwright, TanStack Query and shadcn, only the rules that nothing else covers           | 45       | Colors past the theme, a test that does not wait, a query key written by hand                                 |
| `regexp/no-super-linear-backtracking`                                                                  | 3        | A search in text that never ends on a long line                                                               |
| `runhall/no-lost-callback` and `runhall/check-aborted`                                                 | 9        | An older answer that replaces a newer one, a cancel that nobody sees                                          |
| `runhall/explained-disable`                                                                            | 14       | A rule switched off without a reason                                                                          |
| fallow for exports, files, packages, parameters and props that nobody uses                             | 75       | Dead code, before a file is split                                                                             |
| Types also in the linter. `tsc` still decides                                                          | 0        | Type errors in a file that no `tsc` reads, as the scripts were                                                |
| Three checks of the migrated database                                                                  | 0        | A key whose delete would fail, a function with an open search path, a schema that differs from the migrations |
| Links in these documents, and `zizmor` for the workflows                                               | 0        | A link that a move breaks, a workflow that strangers can use                                                  |
| Browser tests fail on an error in the page                                                             | not run  | A crash that no test looks at                                                                                 |

**With the new folders**

| Check                                                                                | Findings                 | Catches                                                       |
| ------------------------------------------------------------------------------------ | ------------------------ | ------------------------------------------------------------- |
| The zones of fallow                                                                  | with the move            | An import that goes up or into the private part of a feature  |
| Requests only in `api`, `fetch` only in `lib/api` and in clients                     | 100 files                | A component that talks to the server                          |
| Dates and numbers only in `lib/format`, a new ID for a retry only in the shared hook | 26 for dates             | The same date written in two ways, a retry that creates twice |
| `process.env` only where a program starts                                            | 0                        | A setting that is read in the middle of the code              |
| `runhall/no-app-clock` in repositories                                               | 18                       | Times from two clocks                                         |
| No notice in a callback that is lost with its component                              | 50                       | A message that nobody sees                                    |
| `hold` and `lock` return a token, and what needs one takes it as a parameter         | 73 comments say it today | A change without its lock. The compiler checks it             |
| Copied code from 80 tokens                                                           | 4                        | The same component twice                                      |

**At the end, when the large files are split**

| Limit                                                                                                         | Above it today  |
| ------------------------------------------------------------------------------------------------------------- | --------------- |
| 100 lines for a function                                                                                      | 149             |
| 500 lines for a file, without tests, generated files and `components/ui`                                      | 36              |
| Complexity of 20                                                                                              | 91              |
| No imports in a circle, also of types                                                                         | 86              |
| No condition inside a condition (`a ? b : c ? d : e`)                                                         | 303             |
| No pull request takes a function above a cognitive complexity of 25. Until then it is only a note at the line | 5 of the last 8 |

The last commit of the move sorts all imports and Tailwind classes. Only the formatter writes it.

**Left out on purpose.** Rules whose findings were mostly fine code: conditions that need a real boolean, `await` in a loop, the index as a key in lists that nobody sorts, the number of parameters, and lists of rules about style. Tools that repeat others: squawk, splinter, sonarjs, `eslint-plugin-security`, `eslint-plugin-zod`, hadolint. A check at each commit: it would have stopped none of the last 25 failed runs. Coverage: tests that such a number does not count cover most of the behaviour.

Tools do not find everything. Of 244 fixes in the history, rules reach about 11. Most of the others were about time, protocols and missing rules of the business. Tests, types and one shared place for each pattern catch those.

## How we know that nothing changed

| Check                                     | Pins                                                                                                                                                                              | Runs                     |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `apps/api/test/pins.test.ts`              | Routes with their layers, which routes fit the same address, contracts, agent tools, prompts, emails                                                                              | `pnpm run verify`        |
| `apps/api/test/routes.test.ts`            | Each endpoint is registered once with its own contract and asks for a session first, except those named there. Of two routes that fit one address, the more exact one comes first | `pnpm run verify`        |
| `packages/shared/test/endpoints.test.ts`  | A contract names the parts of its path, and an answer reads the same when it is read twice                                                                                        | `pnpm run verify`        |
| `apps/api/test/paths.test.ts`             | Which values each part of each path accepts, and what comes out                                                                                                                   | `pnpm run verify`        |
| `apps/api/test/model-requests.db.test.ts` | What a model gets from a run, a turn of Codex and a draft, with connected tools and server skills                                                                                 | `pnpm run test:db`       |
| `apps/api/test/tool-cards.db.test.ts`     | Cards, results and refusals of the tools that change something, and what the model hears about them                                                                               | `pnpm run test:db`       |
| `apps/api/test/extra-fields.ts`           | No answer of routines and the inbox has a field beyond its contract. It goes away with the old form                                                                               | `pnpm run test:db`       |
| `pnpm run screens:compare`                | The looks of every screen, and that none asks the server for something new                                                                                                        | By hand, on one computer |

A move never changes one of these snapshots. When a change is meant, `pnpm run pins:update` writes them again, and the pull request shows the difference. It needs the stack.

A contract is pinned as a hash of its JSON schema. That schema leaves out what only code does, such as `.trim()`, `.toLowerCase()` and `.refine()`. A change of these does not show there, so a review has to look for it when schemas move.

For the looks, run `pnpm run screens:record before`, make the change, run `pnpm run screens:record after` and then `pnpm run screens:compare before after`. It lists every screen that differs with the number of pixels.

## Faults found on the way

Each is reproduced first and fixed in a commit of its own, with a test.

| Fault                                                                                                                 | Goes with                    |
| --------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| An older answer replaces a newer one in the settings of agents, skills and the workspace                              | Fixed                        |
| The names for mentions stay after a change of the account                                                             | Fixed                        |
| Deleting a stage or a field of sales, or removing a link, does not wait for a save that is under way                  | `api` of sales               |
| A new contact can propose a company that exists, because the list still loads. Four more places say "empty" too early | `api` of sales, skills, chat |
| "Version n is in use" never shows after a skill is updated                                                            | Skills                       |
| The word "undefined" can get into eight texts                                                                         | Fixed                        |
| Switching a skill saves a version of the agent without telling open screens                                           | Agents in the API            |
| Sales reports load their charts with every page                                                                       | The routes of the web app    |
| All screens but four load at the start                                                                                | The routes of the web app    |

## Order of the work

Moves and changes are separate commits. A move commit holds only what a script wrote: the moved files, their imports, the zones and the paths in the documents. API, shared code and web app moved in one pull request, when no other branch was open. So nobody had to follow, and the script stayed out of the repo.

| Step | What                                                                                                         | State |
| ---- | ------------------------------------------------------------------------------------------------------------ | ----- |
| 0    | The checks that nothing changed, and this plan                                                               | Done  |
| 1    | Checks that need no change in the app                                                                        | Begun |
| 2    | The open work on [routines](routines.md) lands                                                               | Done  |
| 3    | Files move to their new folders, and the zones with them. Then the formatter sorts                           | Done  |
| 4    | Dead code goes, the lint rules from "After the move, before files are split" come, with their findings fixed | Done  |
| 5    | Runner: layers, masking in one place, then ChatGPT, Codex and Claude                                         | Begun |
| 6    | The contract for each area, and the routes for each area                                                     | Begun |
| 7    | API: one file for each agent tool, pure rules out of services, Zod out of services, clients of their own     | Begun |
| 8    | Web app: queries and changes to `api`, then screens and components are split and load when they are opened   | Begun |
| 9    | CSS: three files and the building blocks                                                                     | Open  |
| 10   | The limits from "At the end"                                                                                 | Open  |
| 11   | AGENTS.md and these documents describe only the new structure                                                | Open  |

**Step 4.** Dead code is gone, and `pnpm run verify` fails when new comes in, also for what our own packages export. In a pull request, a function that is new or got harder to read gets a note at its line from a cognitive complexity of 25. The lint rules are on, with their findings fixed.

**Step 6.** Each area has its schemas and its `endpoints.ts`, and `packages/shared/src/endpoints.ts` puts them together. `api` there holds the contracts by what they are about, so the API and the web app both say `api.issues.read`. A contract has the method, the path, and a schema for `param`, `json` and `response`. A stream has `event` instead of `response`. One without either answers with something else than JSON, such as a file or a socket.

`defineHandler` in `app/handler.ts` makes a route from its contract. It asks for a session, checks the request and then the answer, so an answer never has a field that its contract does not name. An answer that does not fit is a 500. The log says which field of which route it was, and nothing of what was in it. `defineOpenHandler` is the same without a session. What has to happen before a request is read, such as a limit, is a layer in front. `routes.test.ts` names each route without a contract and the reason.

Routines and the inbox still have the old form, `endpoints`, and `app/routes.ts` registers it. Both go away together, once the open work on routines has landed.

**Step 7.** The list of all agent tools is in `app/agent-tools.ts`, and `app/create-runtime.ts` gives it to the runtime. The runtime and `platform` know no area. Tools that read get `inRecords` and open no transaction of their own. What only one area uses is in that area. Each area owns its repositories, and `database/` has the transactions, the scope of a workspace, what empties Trash, and their list. The queries for the clock of routines are still there, until the open work on routines lands. The larger files of tools are still to be split.
