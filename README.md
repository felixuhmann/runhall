# Company OS

An open-source operating system for a small team running a company of agents. Temporary project name. Apache-2.0.

**First slices in progress.** People can sign in, create workspaces, invite teammates and manage roles. A workspace can write, link, restrict, search, delete and restore Markdown pages. Each workspace is isolated in the database. See how [the foundation](docs/architecture/README.md#foundation) and [shared pages](docs/architecture/README.md#shared-pages) work, and what is still open for [the first](docs/meetings/2026-12-25/decisions.md#foundation-slice) and [the second](docs/meetings/2026-12-25/decisions.md#shared-pages-slice). Members can make public and private agents, ask them a question and get an answer from the pages they may read, with a model the owner connected. They can add to the question while the agent works, continue it after a pause, follow up on the answer and return to earlier threads. The team tracks its work in [issues](docs/architecture/README.md#issues), each with a status, a priority, an assignee and a due day, saves views of them for everyone, and groups it in [projects](docs/architecture/README.md#projects) with milestones, a home page and updates that say how they stand. An objective is a goal that projects serve. An agent can work on an issue beside its assignee and reports there. [Sales](docs/architecture/README.md#customers) has the companies and contacts of the team, with one company for each domain, shows the projects and issues of each company, and has its [deals](docs/architecture/README.md#deals) on a board by stage, each with its next [follow-up](docs/architecture/README.md#follow-ups), which is an issue. A team can add [fields of its own](docs/architecture/README.md#fields-of-your-own) to all three. [Comments, calls, meetings and emails](docs/architecture/README.md#activity-of-sales) on companies and deals say what was said last, and an agent that is mentioned there works on it and answers there. All three come from a [CSV file](docs/architecture/README.md#import-export-and-merging) and go to one, and two that are the same become one. [Reports](docs/architecture/README.md#reports) counts what was won and lost, and why. [Agents work together](docs/architecture/README.md#agents-work-together) in task threads. Ask one for something regular, such as a summary every Friday at 4, and it keeps a [routine](docs/architecture/README.md#routines) that begins by itself. It can also [suggest one](docs/architecture/README.md#suggested-routines), which does nothing until someone adds it. One page shows every routine, what needs attention and how each run went. Ask it to look again in an hour, and it comes back to the same thread. Start a message with `@` to choose another agent or leave a teammate a note. Read the [product direction](docs/DIRECTION.md), the [user stories by feature](docs/CATALOG.md) and the [non-functional requirements](docs/NON_FUNCTIONAL.md). The [approved catalog](docs/PRODUCT.md) stays empty until the detailed criteria are accepted.

## Run it

You need Node 22.23.5, pnpm 12.23.0 and Docker. From the repository root run

```sh
pnpm install --frozen-lockfile
pnpm run db:generate
pnpm run stack
pnpm run dev
```

`stack` starts PostgreSQL and a local mail catcher, applies migrations, fetches the [model for search](docs/architecture/README.md#search) once for this machine (234 MB, into `~/.cache/runhall`), writes `.env` and prints two addresses. `dev` starts the website, the API and the worker that answers questions. Open the first address to use the app. Confirmation links, invitations and password resets arrive at the second, and nothing leaves your machine. The first account you confirm becomes the admin of the installation. Everyone after that needs an invitation, unless the admin opens sign-ups under Installation settings. Every checkout gets its own ports, database and password, so several worktrees can run at once. Stop it with `node scripts/stack/stack.ts down`. The data stays until you remove the Docker volume.

Agents get computers of their own once you have built their image with `pnpm run computer`. That takes a few minutes and is needed again after a change in `packages/computer`. Everything else works without it.

| Check              | Command                   | Needs the stack |
| ------------------ | ------------------------- | --------------- |
| Lint, types, units | `pnpm run verify`         | No              |
| Your devices       | `pnpm run test:runner`    | No              |
| Database and API   | `pnpm run test:db`        | Yes             |
| Browser journeys   | `pnpm run test:e2e`       | Yes             |
| Speed of issues    | `pnpm run test:speed`     | Yes             |
| Killed workers     | `pnpm run test:crashes`   | Yes             |
| Agent computers    | `pnpm run test:computer`  | Yes             |
| Looks of screens   | `pnpm run screens:record` | Yes             |

`test:computer` builds the image of [an agent’s computer](docs/architecture/agents.md#the-computer) from `packages/computer`, starts containers of it and removes them again. GitHub runs it [every night](.github/workflows/computer.yml), when someone starts it and when a pull request changes that file or `packages/computer`, not for every push. Database and browser tests recreate their own databases, named `runhall_test…`, and leave your data alone. Browser tests need Chromium once, with `pnpm exec playwright install chromium`. On a public server, sign up before anyone else can reach it. An installation outside this setup runs the API, `apps/api/src/index.ts`, and at least one worker, `apps/api/src/worker.ts`, with the same environment. More workers share the questions and tasks, and one that stops hands its work to another. With computers for agents they all run on [one machine](#host-computers). It needs the variables in [.env.example](.env.example), including a mail server and the folder of the model for search. `node scripts/stack/search-model.ts <folder>` fetches that one. PostgreSQL needs the extensions pgvector and pg_trgm, tested with 1.0.0 as in `compose.yaml`. The API and each worker take about 600 MB of memory.

## Connect your own computer

Open **Your devices** behind your picture and run the command that it shows on a computer with macOS or Linux and Node 22.13 or newer. Then open the link and enter the code. In an **Only me** thread, an agent can then [think there](docs/architecture/README.md#claude-code-on-your-own-computer) with your own plan or key. For Claude, install Claude Code 2.1.358 or newer on that computer and sign in to it once. An API key belongs into `~/.claude/settings.json`, because the runner does not see the variables of your terminal. For [Codex](docs/architecture/README.md#codex-on-your-own-computer) on your ChatGPT plan, install Codex 0.180.0 or newer there. **Your devices** then shows a second command that signs in with ChatGPT, also if you already use Codex on that computer. `pnpm run dev` builds the [runner](docs/architecture/README.md#your-devices) by itself. Another installation needs `pnpm run build` before the API starts, and again after an update. Its `BASE_URL` has to start with `https://`, unless it is on a private network. A proxy in front of it has to pass WebSockets and the `Authorization` header below `/api`.

## Host computers

Set `DOCKER_SOCKET` and `COMPUTER_IMAGE` for the API and every worker. All of them and Docker must run on one machine, because they reach a computer on a port of 127.0.0.1. After a new image, each computer gets a new container the next time it wakes up and keeps its home folder. Software outside of it is gone until `~/setup.sh` installs it again.

**What was tried.** Everything was tested on one ARM Mac with Docker through OrbStack. The image also builds for Intel and passed a [short check](docs/research/computer-measurements.md#intel) under emulation on such a Mac, not on an Intel processor. No Linux server has run it yet, neither Intel nor ARM. Before you rely on one, check there that a command cannot reach your private network, because that depends on the kernel and the firewall of the server.

The home folders are Docker volumes named `runhall-<ID>`. A backup of PostgreSQL does not hold them, and without them every computer says that its files are gone. Back up each one while its container is stopped, together with its labels:

```sh
docker volume ls --quiet --filter label=runhall.installation
docker volume inspect --format '{{json .Labels}}' runhall-<ID> > runhall-<ID>.json
docker run --rm --volume runhall-<ID>:/from:ro --volume "$PWD":/to debian:13-slim \
  tar --create --gzip --numeric-owner --file /to/runhall-<ID>.tar.gz --directory /from .
```

To restore one, create the volume with the same name and both labels before the worker starts, and unpack the file into it. PostgreSQL has to come from the same time, and `ENCRYPTION_KEY` has to be the same.

```sh
docker volume create --label runhall.installation=<value> --label runhall.computer=<ID> runhall-<ID>
docker run --rm --volume runhall-<ID>:/to --volume "$PWD":/from:ro debian:13-slim \
  tar --extract --gzip --numeric-owner --file /from/runhall-<ID>.tar.gz --directory /to
```

## Connect tools

In **Connections → MCP servers**, an owner or admin adds a name and the public HTTPS address of an MCP server. Add any custom headers the provider requires. Whoever can edit an agent can also add one only for that agent, there or in the agent’s **Settings → Tools**. Choose **Connect** and name the account. Runhall checks whether to ask for a key or send you to the provider to sign in. A provider without dynamic registration needs a public client ID with the callback `BASE_URL/api/tool-oauth/callback`. In an agent’s **Settings → Tools**, choose the tools it may use. [Account selection](docs/architecture/README.md#tool-identity) explains whose account a call uses.

A [plugin](docs/architecture/README.md#plugins) brings skills and MCP servers together. Add one from a public GitHub repository or upload it under **Connections → Plugins**. A skill or a plugin can be for everyone or for one agent, like a server.

## Explore the prototype

[Story-to-frame map and guided paths](docs/PROTOTYPE.md) · [Editable FigCraft file](design/Runhall.figcraft) · [Offline walkthrough](design/Runhall.html)

Runhall is the design working title. The walkthrough uses fictional data and scripted interactions. Select **Forma Labs** above the sidebar to switch workspaces or create one. The design represents isolated tenants on one self-hosted or managed installation. No access controls run inside the prototype.

In Forma Labs, choose **Origin thread** on an inbox card to open the conversation behind it. The oldest decision opens first. Select **Up next** to expand the others. In chat, use the checkmark beside a thread to settle it and **Reopen** to restore it. Choose Automations to explore a branching workflow, CRM for companies and contacts, or Sales for deals. Connections, Teammates and Settings are at the bottom of the sidebar. In agent chat, open the three-dot menu to configure the current agent. Open **Company brain → Edit page → Save page** to see a Markdown link appear in the sidebar. On **Finance handbook**, try **Access** or **… → Move to Trash → Trash → Restore**. Ask the brain and Graph view remain available.

Choose **Projects → Northstar** in the sidebar. Overview shows milestones, a recent update and linked resources. Use **Link a page** to attach an existing Brain page. Choose **Issues → Open filtered board** within the project to see just its work.

In **Cleo → New thread**, selecting **Mira’s MacBook** changes the audience to **Only me**. The walkthrough still lets you select Everyone on a personal plan and launch a personal run from Atlas’s main chat. Those examples predate the [shared thread rules](docs/requirements/providers.md#model-9-choose-an-environment-for-a-thread). Personal plans are private. The proposed [Share with workspace](docs/requirements/providers.md#model-11-share-a-finished-private-conversation) action creates a separate shared conversation after a run stops.

Use **Settings → Execution environments** to try device pairing, workspace defaults and run recovery. Personal sign-in, pairing, model calls and costs use sample data.

In **Settings → Execution environments → Mira’s MacBook → Open desktop app → Local harnesses**, try Codex, Claude Code or Gemini. The desktop app manages the integration. In the web app, use **Connections → Skills → Meeting actions** to configure instructions and agents. In **Cleo → Northstar kickoff**, open the thread’s three-dot menu and snooze it. Switch to Ana’s view to wake it for everyone.

In the sidebar, choose **Issues**. Try **Group by → Project**, then switch between Board and List. Use **Filter** to narrow the results by project, priority or assignee. Clear the filter and select **BIL-42 · Checkout retries**. Move it to Waiting and choose **Ask about this issue**. The answer cites the issue and links back to it. The board’s **Issues in company brain** link and List tab also open these same records.

In the issue composer, choose **@ Agent → Atlas → Comment → Open session** to follow the delegated work.

Use **Notetaker → New meeting** to open live transcription immediately. The example matches BIL-42 after saving. To start with that issue selected, open BIL-42 and choose **Record meeting → Start recording**. Wait ten seconds for Jay’s commitment, then choose **Stop & save → Open BIL-42 → Ask about this meeting**. This simulates a microphone and transcription with timed frames. It never captures audio.

The FigCraft canvas groups 240 views into 15 areas with a separate first-run entry point. In Present, choosing an issue, agent or workspace changes the data on a shared frame. To inspect an example on the canvas, select the frame and change the matching variable mode. The [story map](docs/PROTOTYPE.md) uses the same three-digit frame numbers.

The offline walkthrough keeps one section per view and a template per example. FigCraft’s standard HTML export captures only the current appearance of variable-bound layers. When updating a view, render each affected mode and replace its WebP image in the matching template. Keep the example IDs stable for links and guided paths.

## Working on requirements

Edit the feature files under [docs/requirements](docs/requirements/). Each story has a stable ID, role, goal, acceptance criteria and source link. Phase hints in the source files are provisional. The full catalog is organized by feature and carries no release sequencing. Keep a Mermaid flow with each feature. Record changes in dated notes. Regenerate both indexes with `pnpm run catalog`. Do not edit the indexes manually.

[Engineering playbook](https://felixuhmann.com/blog/agentic-engineering) · [Contributor instructions](AGENTS.md) · [License](LICENSE)
