# Working in this repo

- The [foundation slice](docs/architecture/README.md#foundation) is approved and being built. Wait for explicit approval before implementing any other feature. Read [direction](docs/DIRECTION.md), [decisions](docs/meetings/2026-12-24/decisions.md) and [catalog](docs/CATALOG.md).
- Use Parallel through Executor MCP for web research. Use search and extract in the Parallel namespace. Only fall back if unavailable or failing, and disclose that.
- Follow the [engineering playbook](https://felixuhmann.com/blog/agentic-engineering). Use a separate worktree for each implementation agent. Keep ports, database, logs and browser state separate.
- Run the pinned Node and pnpm versions. Setup is in [README](README.md). Run `pnpm run catalog` after story edits and `pnpm run verify` before every commit. Run `pnpm run test:db` after changing the API, contract or database and `pnpm run test:e2e` after changing a screen.
- Edit source stories in [requirements](docs/requirements/). Preserve stable IDs. Record decisions under dated meeting notes. Do not mark draft acceptance criteria approved by inference.
- Browser code imports shared contracts only from this workspace. Keep controllers, services, domain and repositories separate. Only repositories import the database package. Prisma stays inside that package. A new workspace table needs a row-level security policy. Query it only through `inScope`.
- Keep the wireframes in [FigCraft](design/Runhall.figcraft) roughly in step with the product. They model user flows and are a rough prototype, not a specification, so the app need not match them. When you add or change a user screen or an email, update its frame on the "Runhall · User flows" page through the FigCraft MCP server. Do not write tests that compare the two.
- Keep secrets, raw transcripts and private account data out of Git. Account connection alone never adds company knowledge.
- Project skills belong in `.agents/skills/`. Add a feature verification map when there is an approved screen and endpoint. Use PStack companion skills only during PStack work.
