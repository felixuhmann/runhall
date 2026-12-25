# Hosting, identity, migration and recovery

24 December 2026 · Updated for multiple independent workspaces per installation. A hosting customer should be able to move one workspace without exporting other teams or the private work of its members.

## Identity and continuity

An account can create a private workspace or a team workspace and accept invitations to other teams. [Better Auth’s organization plugin](https://www.better-auth.com/docs/plugins/organization) supplies memberships, roles and invitations. Evaluate the plugin alongside the [workspace isolation proposal](../architecture/README.md#workspace-isolation). Treat joining a company, connecting an external service and exposing a tool to an agent as separate actions. Require the invited identity, enforce expiry, reject reuse and never silently merge accounts on a matching display name.

Allow a second owner for team workspaces. Private workspaces stay single-owner. Offer offline recovery codes using [two-factor recovery](https://www.better-auth.com/docs/plugins/2fa). Do not remove the last team owner until ownership transfers. Recovering a team role cannot transfer control of the owner’s account, other teams or private workspace. Installation disaster recovery is a separate operator responsibility.

[Session revocation and cookie caching](https://www.better-auth.com/docs/concepts/session-management) are separate concerns. Check current membership at sensitive reads and dispatch, including queued jobs and incoming MCP requests. A revoked user’s open browser must lose access. A job using a departed member’s grant should pause for reassignment. Company-owned automations continue under their own identity.

[Better Auth’s options](https://www.better-auth.com/docs/reference/options) list OAuth token encryption as off by default. Verify support in the installed version, enable it for identity tokens and keep agent tool credentials in a separate protected store. Use per-service [Compose secrets](https://docs.docker.com/compose/how-tos/use-secrets/) for deployment secrets and a separate key backup. Never put keys in agent definitions, chat records, exports, prompt traces or support bundles.

## Two different recovery needs

**Moving to a new host.** Use a versioned, documented workspace archive with a manifest, object IDs, schema and application versions, per-file checksums and a report of what could not travel. A new host should be able to read it without the old provider’s account.

- Include workspace-owned conversations, source revisions permitted for export, claims and citations, process history, tasks, decisions, delegation, skill packages with their licenses, agent definitions, schedules, audit receipts and outstanding effects.
- Replace provider connections with named requirements. Export permitted references for external material where possible. Record unavailable evidence explicitly. Omit private account data, session cookies, API credentials, raw private tool results, recovery factors and search caches.
- On import, verify structure, reconcile identities, re-establish secrets and reindex authorized sources. Restore with outbound tools and schedules disabled. Reconcile incomplete effects, stop the old scheduler, then activate the replacement once. Do not execute every missed interval by default.
- Compare counts and links, then ask the same ten reference questions. Confirm that a deleted document stays absent and that the first resumed job cannot resend an acknowledged email.

**Recovering the same installation.** A logical workspace archive alone cannot restore authentication or custom infrastructure. Keep encrypted operational backups of PostgreSQL, separately stored attachments, configuration versions and protected keys. [PostgreSQL dump](https://www.postgresql.org/docs/current/app-pgdump.html) covers one database. Account separately for cluster roles and external files. [Restore guidance](https://www.postgresql.org/docs/current/app-pgrestore.html) warns that importing untrusted dumps can execute arbitrary code. Reserve database backups for trusted operators. [n8n’s recovery guide](https://docs.n8n.io/deploy/host-n8n/keep-n8n-running/backup-and-restore) illustrates why the credential key and database both matter.

Proposed pilot target for managed hosting: restore within four hours with at most one hour of lost writes. Treat this as a test requirement, not a service promise. Practice a missing-key failure, a restore to an empty host and a rollback after an interrupted migration. Until recovery is measured, expose last successful backup and restore status instead of claiming an SLA.

## Business model

Use one Apache-2.0 product. Sell operation of isolated workspaces, upgrades, monitoring, recovery and support. Keep each workspace’s model bill separate initially. [Twenty](https://twenty.com/pricing) illustrates per-user cloud pricing alongside self-hosting. [Docmost](https://docmost.com/pricing) lists community and commercial editions. [n8n](https://n8n.io/pricing) charges by execution volume. These are references for packaging, not evidence that their customers will buy this product.

For an early offer, quote per managed workspace with a stated compute allowance. Do not charge for each agent seat. Measure infrastructure, queue load, storage, backup retention and support time before pricing an always-on service. Test the same deployment in both delivery modes. Ask whether buyers will pay for maintenance and recovery with a realistic costed offer, rather than asking whether hosting sounds useful.
