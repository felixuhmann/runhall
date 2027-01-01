# The structure of the code

The founder approved this structure on 31 December 2026, and all code follows it. Tools check it on every commit, see [what the tools check](code-structure.md#what-the-tools-check).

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

We measured the API on 30 December 2026, when its folders were layers.

| Question                      | Answer                                                                                                       | What follows                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| Do changes stay in one layer? | No. 202 of 215 commits that touch several API files change several layers, and 169 of these stay in one area | Folders by area, not by layer                    |
| Are the areas independent?    | No. 981 of 1,309 imports go to another area, and 21 of 22 areas are in one cycle                             | No sealed modules, no index files                |
| Are the layers clean?         | Yes. No two of 227 files import each other in a circle when the code runs                                    | Keep the rules of the layers, and check them     |
| Is there an order of areas?   | One: the agent runtime does not need the work of the company. 1 import goes against it                       | One direction between the two, and it is checked |

In the web app, features use each other too: an issue has a deal, and a deal has issues. So they may, but only the part that is meant for it.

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

The main file of a role has the name of the area. A further file has the name of its thing, such as `comments.service.ts`.

- **Customers, deals, sales activity, sales fields and sales import are areas of their own.** As one area they would form a circle with issues and projects.
- **The agent runtime never imports a service of the company.** It is runs, threads, agents, skills, learning, connections, models, computers, devices, files, tools and routines. It learns of the tools of other areas in `app`.
- **Areas call each other directly.** A service calls the service of the other area and passes its `records`, so that both work in one transaction. Rules, schemas and text are open to all.
- **A function that takes `runtime` and `actor` opens one transaction. A function that takes `records` opens none.**
- **A repository belongs to the area whose tables it is about.** One that works in a workspace takes the transaction, and `database/records.ts` lists it. What runs before a workspace is known, such as signing in or the connection of a computer, takes the client, and `database/database.ts` lists it. These two are functions of their own, also in one file.
- **The tools of agents** are listed in `app/agent-tools.ts`, and `app/create-runtime.ts` gives them to the runtime. Tools that read get `inRecords` and open no transaction of their own.
- There is no container for dependencies, no interface with one implementation, and no general create, read, update and delete.

## HTTP

Each area has its contract in `packages/shared`, with everything both sides need:

```ts
export const issues = {
  read: { method: "GET", path: "/api/workspaces/:workspaceId/issues/:number", param, response },
};
```

The API answers it with `issueRoutes.get(issues.read.path, defineHandler(issues.read)(…))`, which checks what comes in. The web app calls `call(api.issues.read, { param: { … } })`. The types on both sides come from the contract.

- **`packages/shared/src/endpoints.ts` puts the contracts together** as `api`, by what they are about, so the API and the web app both say `api.issues.read`. A contract has the method, the path, and a schema for `param`, `json` and `response`. A stream has `event` instead of `response`. One without either answers with something else than JSON, such as a file or a socket.
- **`defineHandler` in `app/handler.ts`** asks for a session, checks the request and then the answer, so an answer never has a field that its contract does not name. An answer that does not fit is a 500. The log says which field of which route it was, and nothing of what was in it. `defineOpenHandler` is the same without a session. The one of Hono is experimental, so only this file imports it.
- **What has to happen before a request is read**, such as a limit, is a layer in front. `routes.test.ts` names each route without a contract and the reason.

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
- **Only the screens in `app/screens.ts` load when someone opens them**, because they bring the charts or the chat. With all of them there, the first screen got 128 kB less of 665 kB, but in 180 more files, and it asked for its own file only after the API had answered. It came half a second later at 1.6 Mbit/s and no sooner at 10 Mbit/s or without a limit.

**CSS.** There are three files: `index.css` with the theme, `typeset.css` as shadcn ships it, and `content.css` for the text of pages and the editor, whose markup is not ours. Everything else is styled in a component. `components/ui` stays as shadcn ships it. What our screens repeat, such as the title of a page or a side section, becomes a building block in `components/common`.

## Shared

`packages/shared` has a folder for each area with its contracts, its `endpoints.ts`, and the few rules that both sides need. What all areas use is next to them, such as `primitives.ts` and `names.ts`. Repositories may import it.

## How the rules are kept

`.fallowrc.json` has a zone for each role, and `scripts/test/rules.ts` proves that a wrong import fails. Every file needs a zone, so a file like `issues/helpers.ts` fails too. `scripts/test/layers.ts` refuses a file of a feature that is in none of its six folders, which a zone cannot say.

Some rules are about more than imports of our own files. A service does not import Zod or Hono, apart from the type of a schema. Routes, tools and pure files do not open a transaction, and pure files do not call `fetch`.

## What the tools check

A rule that a tool can check is not left to a review. Rules that begin with `runhall/` are our own. They are in [scripts/lint](../../scripts/lint/config.ts), each with a test. `pnpm run verify` runs all of this, apart from the last two rows, which run on GitHub.

| Check                                                                                        | Catches                                                                                                       |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| The zones of fallow                                                                          | An import that goes up or into the private part of a feature                                                  |
| fallow for exports, files, packages, parameters and props that nobody uses                   | Dead code                                                                                                     |
| Copied code from 80 tokens                                                                   | The same component twice                                                                                      |
| Requests only in `api`, `fetch` only in `lib/api` and in clients                             | A component that talks to the server                                                                          |
| Dates and numbers only in `lib/format`, a new ID for a retry only in the shared hook         | The same date written in two ways, a retry that creates twice                                                 |
| `process.env` only where a program starts                                                    | A setting that is read in the middle of the code                                                              |
| oxlint with the category `correctness`, and more rules that know the types                   | The word "undefined" in a text, deprecated calls, conditions that are always true                             |
| React Doctor, Playwright, TanStack Query and shadcn, only the rules that nothing else covers | Colors past the theme, a test that does not wait, a query key written by hand                                 |
| `regexp/no-super-linear-backtracking`                                                        | A search in text that never ends on a long line                                                               |
| `runhall/no-lost-callback` and `runhall/check-aborted`                                       | An older answer that replaces a newer one, a message that nobody sees, a cancel that nobody notices           |
| `runhall/named-icon`                                                                         | A button with only an icon whose name nobody can see                                                          |
| `runhall/register-in-order`                                                                  | A refused form that moves the focus past the first wrong field                                                |
| `runhall/explained-disable`                                                                  | A rule switched off without a reason                                                                          |
| Types also in the linter. `tsc` still decides                                                | Type errors in a file that no `tsc` reads                                                                     |
| Links in these documents                                                                     | A link that a move breaks                                                                                     |
| Three checks of the migrated database, with `pnpm run test:db`                               | A key whose delete would fail, a function with an open search path, a schema that differs from the migrations |
| `zizmor` for the workflows                                                                   | A workflow that strangers can use                                                                             |

**Limits for all sources**, which are the API, the runner, the packages and the web app, without tests, generated files and `components/ui`:

| Limit                                                 | Counted how                                                                                   |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 500 lines for a file                                  |                                                                                               |
| 100 lines for a function                              | Without blank lines and comments. Not in repositories, because one is a list of short queries |
| Complexity of 20                                      | A `switch` counts once, because it is one decision however many kinds there are               |
| Cognitive complexity of 25                            |                                                                                               |
| No imports in a circle, also of types                 |                                                                                               |
| No condition inside a condition (`a ? b : c ? d : e`) |                                                                                               |

A function that is clearer whole stays so, with the reason at the line that switches the rule off. The formatter sorts all imports and Tailwind classes.

**Two that we looked at and left out.**

- **A token from `hold` and `lock`**, which whoever needs the lock takes as a parameter. 73 comments say today which lock a function needs. A token would add a parameter that nobody reads to these functions and to those that call them, and it would not say which row is locked or in which transaction. Where the locked row itself is used, it is the parameter, such as `HeldRun`.
- **No time of the app in repositories.** In nearly all of the 18 places nothing compares that time with one of the database: it is shown, marks that something happened, or meets only other times of the app. Taking it from the database would turn plain updates into SQL or add a query. What counts is the pair: a time that is compared with one of the database has to come from there, such as when a run paused, which the inbox compares with when someone read the thread.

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
| `pnpm run screens:compare`                | The looks of every screen, and that none asks the server for something new                                                                                                        | By hand, on one computer |

A move never changes one of these snapshots. When a change is meant, `pnpm run pins:update` writes them again, and the pull request shows the difference. It needs the stack.

A contract is pinned as a hash of its JSON schema. That schema leaves out what only code does, such as `.trim()`, `.toLowerCase()` and `.refine()`. A change of these does not show there, so a review has to look for it when schemas move.

For the looks, run `pnpm run screens:record before`, make the change, run `pnpm run screens:record after` and then `pnpm run screens:compare before after`. It lists every screen that differs with the number of pixels. Of a chat it has finished work, open requests, an answer on its way and a message that did not arrive.
