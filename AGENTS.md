# Working in this repo

- Current phase is requirements discovery. Wait for explicit feature approval before implementation. Read [direction](docs/DIRECTION.md), [decisions](docs/meetings/2026-12-24/decisions.md) and [catalog](docs/CATALOG.md).
- Use Parallel through Executor MCP for web research. Use search and extract in the Parallel namespace. Only fall back if unavailable or failing, and disclose that.
- Follow the [engineering playbook](https://felixuhmann.com/blog/agentic-engineering). Use a separate worktree for each implementation agent. Keep ports, database, logs and browser state separate.
- Run the pinned Node and pnpm versions. Setup is in [README](README.md). Run `pnpm run catalog` after story edits and `pnpm run verify` for current planning and framework checks.
- Edit source stories in [requirements](docs/requirements/). Preserve stable IDs. Record decisions under dated meeting notes. Do not mark draft acceptance criteria approved by inference.
- Browser code imports shared contracts only from this workspace. Keep controllers, services, domain and repositories separate. Only repositories import the database package. Prisma stays inside that package.
- Keep secrets, raw transcripts and private account data out of Git. Account connection alone never adds company knowledge.
- Project skills belong in `.agents/skills/`. Add a feature verification map when there is an approved screen and endpoint. Use PStack companion skills only during PStack work.
