# Company OS

An open-source operating system for a small team running a company of agents. Temporary project name. Apache-2.0.

**Requirements discovery.** Start with the [research brief](docs/research/README.md) and [product direction](docs/DIRECTION.md), then review the [user stories by feature](docs/CATALOG.md), [non-functional requirements](docs/NON_FUNCTIONAL.md) and [latest decisions](docs/meetings/2026-12-25/decisions.md#requirements-review). No product features are implemented. The [approved catalog](docs/PRODUCT.md) stays empty until the detailed criteria are accepted.

## Explore the prototype

[Story-to-frame map and guided paths](docs/PROTOTYPE.md) · [Editable FigCraft file](design/Runhall.figcraft) · [Offline walkthrough](design/Runhall.html)

Runhall is the design working title. The walkthrough uses fictional data and scripted interactions. Select **Forma Labs** above the sidebar to switch workspaces or create a team or private workspace. Ask the same question about studio availability in Juniper and Personal to compare their sources. The design represents isolated tenants on one self-hosted or managed installation. No access controls run inside the prototype.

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

Edit the feature files under [docs/requirements](docs/requirements/). Each story has a stable ID, role, goal, acceptance criteria and source link. Phase hints in the source files are provisional. The full catalog is organized by feature and carries no release sequencing. Keep a Mermaid flow with each feature. Record changes in dated notes. Regenerate both indexes with `pnpm run catalog`. The workspace build also includes catalog generation. Do not edit the indexes manually.

## Framework setup

Use Node 22.23.5 and pnpm 12.23.0. From the repository root run

```sh
pnpm install --frozen-lockfile
pnpm run db:generate
pnpm run verify
```

Verification currently covers catalog generation, formatting, lint, type checks, documentation tests and import boundaries. `pnpm run test:rules` checks allowed and forbidden database imports using temporary fixtures. Playwright is installed for later workflows. No end-to-end feature tests or live integrations exist.

The [architecture notes](docs/architecture/README.md) distinguish installed tooling from proposed runtime choices. The optional `pnpm run dev` starts a blank React shell and an empty Hono server. Use distinct WEB_PORT and API_PORT environment variables per worktree. No external service or database is required to review the docs.

For future database work, copy [.env.example](.env.example) to .env, set a unique local DB_PASSWORD and run `docker compose -p company-local up -d --wait`. Choose a different project name for each checkout. Find the assigned port with `docker compose -p company-local port db 5432`. Set DATABASE_URL for the postgres database using that port and user postgres. Stop with `docker compose -p company-local down`. The volume persists.

[Engineering playbook](https://felixuhmann.com/blog/agentic-engineering) · [Contributor instructions](AGENTS.md) · [License](LICENSE)
