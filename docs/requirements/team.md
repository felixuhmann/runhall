# Multiplayer workspace

```mermaid
flowchart LR
  U[Sign in] --> W[Select or create a workspace]
  W --> B[Invite people and register agents]
  B --> C[Create workspace activity]
  C --> D[Agent main thread]
  D --> E[Teammate replies in context]
```

## TEAM-1 Start a company

Draft · First · [Source](../meetings/2026-12-24/decisions.md#team)

As a founder, I want a dedicated workspace for each company so its team and agents can share context.

1. A signed-in owner creates a company and invites up to 19 colleagues in the pilot scenario.
2. Accepting an invite twice yields one membership and expired invitations fail.
3. Distinguish the agent, the person running it and the account used for the tool action. Sharing an agent shares no user credentials.

## TEAM-2 Share work in progress

Draft · First · [Source](../meetings/2026-12-24/decisions.md#team)

As a teammate, I want to continue another person’s thread without repeating context.

1. A person and agent can both append findings to one objective with actor and time.
2. Two viewers see the same owners, status and last outcome after refresh.
3. A teammate joining the thread can see unresolved choices, cited facts and completed attempts before replying.

## TEAM-3 Share company context by default

Draft · First · [Source](../meetings/2026-12-24/decisions.md#team)

As a workspace member, I want material brought into company memory available to the whole team so every person and agent can work from it.

1. Work recorded in the company workspace by one member is discoverable by another member and a company agent without per-user sharing steps.
2. Connecting a personal or work account creates no company content. Account data remains outside the company brain unless deliberately contributed to workspace work.
3. Another company or a removed member cannot retrieve the shared material. A private lookup never writes private details into company logs, embeddings, searchable memory, activity or shared model context.

## TEAM-4 Run from another surface

Draft · Next · [Source](../meetings/2026-12-24/decisions.md#team)

As a teammate, I want to ask a bot for progress without leaving chat.

1. A linked chat identity can ask about one project and receive source links.
2. Replying to a choice updates the same inbox item.
3. A shared channel never receives a private answer meant for one member.

## TEAM-5 Add finer read permissions

Draft · First · [Source](../meetings/2026-12-25/decisions.md#team)

As a workspace owner, I want to limit a page to selected roles, people and agents from day one so I can keep sensitive work inside the company workspace.

1. A restricted passage is absent from unauthorized answers, titles, counts, exports and agent context.
2. An existing summary inherits the restriction or is regenerated without those facts.
3. Restoring company access makes the item searchable again without duplicate records.
4. Open Visibility on a document to choose everyone or selected roles and people. The owner creates roles, such as Finance, and chooses who is in them. A role decides what its people can read, never what they can change. A role can be unrestricted and then reads every page, as the owner does. A public agent holds roles like a person and reads with them, and only people who hold all of its roles can use it, so it reveals nothing to someone who could not read the page. A role cannot be deleted while an agent has it.

## TEAM-6 Manage company settings

Draft · First · [Source](../meetings/2026-12-25/decisions.md#team)

As a company owner, I want one place to manage workspace identity, defaults and operating settings.

1. The company profile identifies the workspace, owner, language and time zone. Saving a change shows who saved it.
2. Changing the default time zone affects new schedules and preserves the zone of existing jobs.
3. Settings opens on General and links to Models and usage and Execution environments. Change a role from that person’s entry in Teammates. Leaving and deleting the workspace share a danger zone in General. Only the owner deletes it, after typing its name. First-run setup stays outside Settings.
4. Under [shared connections](integrations.md#link-11-set-default-connections-for-shared-work), set company defaults per connector. Manage the model provider separately. A member can see the effective account on their action without seeing its credentials.

## TEAM-7 Manage teammates and invitations

Draft · First · [Source](../meetings/2026-12-25/decisions.md#team)

As an administrator, I want to see who can enter the company and adjust their roles.

1. Show each teammate’s name, email and role or invitation status. Filter the same people table by role or invitation status. Keep agents and their ownership in the agent roster. A replacement link invalidates the earlier one and a revoked link cannot create membership.
2. I can review role permissions, promote or demote a teammate and send a password reset link only to their account address.
3. An owner may transfer ownership to another member. The company retains an owner throughout the change.

## TEAM-8 Remove a teammate and reassign work

Draft · First · [Source](../meetings/2026-12-24/decisions.md#team)

As an owner, I want a teammate’s departure to end access while preserving ongoing company work.

1. Before removal, show affected tasks, agents and grants and select a new accountable person.
2. After removal, old sessions and source links stop working. Past activity retains the original author.
3. The next owner gets the work and history. Personal credentials never transfer and affected tools require reauthorization.

## TEAM-9 Create and switch workspaces

Draft · First · [Source](../meetings/2026-12-24/decisions.md#team)

As a member of several companies, I want to switch workspaces under one sign-in so I can work with different teams independently.

1. The account switcher lists only my memberships and my role in each. Creating a workspace makes me its owner and starts with empty content, connections and membership apart from me.
2. The current workspace is visible during work. Switching replaces the inbox, drafts, search, live subscriptions and navigation in that tab. A second tab keeps its own workspace.
3. I can own one workspace and be a member of another. Inviting, promoting, removing or transferring ownership affects only the selected workspace. Company administrators cannot discover a person’s other memberships.

## TEAM-11 Keep workspaces isolated

Draft · First · [Source](../meetings/2026-12-24/decisions.md#team)

As a workspace owner, I want people, agents and services confined to the active workspace so no other tenant can read or alter our work.

1. Equal issue numbers and identical questions in two workspaces return only local records, titles, counts, citations and suggestions. A mismatched or revoked link reveals no protected metadata and performs no write.
2. A recording, live stream, scheduled run or retry stays bound to its starting workspace and authorized actor. Switching views never changes its destination, tool grants, key, memory or cost attribution.
3. Search indexes, model context, caches, files, webhooks, notifications, logs, skills, exports, deletion and recovery obey the same boundary. Missing or conflicting workspace context stops processing.

## TEAM-12 Complete first-run setup

Draft · First · [Source](../meetings/2026-12-25/decisions.md#team)

As an installation owner, I want the first workspace ready for collaborators and agents without repeating setup on every visit.

1. A fresh installation offers initial workspace creation. A repeated submission creates one workspace with one owner.
2. From the welcome view I can invite a teammate, connect workspace inference, add a transcript or describe an agent. I can skip these steps and open the empty inbox.
3. Returning members land in an authorized workspace or its switcher. Setup, hosting, export and restore controls stay out of workspace Settings.
