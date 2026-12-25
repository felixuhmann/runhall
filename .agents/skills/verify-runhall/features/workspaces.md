# Workspaces

A person can own or join several team workspaces and keep private ones. Each has its own people and settings, and nothing crosses between them.

## Sub-features

- `create` makes a team or private workspace, owned by its creator.
- `switch` moves between workspaces, and two tabs can stay in two of them.
- `edit` changes the name and time zone and records who saved last.
- `private` has no members and no way to invite any.
- `isolation` gives outsiders the same answer as a workspace that does not exist.

## How to get to it (user POV)

- Sign in without a workspace. `Create workspace` opens on its own.
- Choose the workspace’s initials at the top of the sidebar, then `Create workspace` or another workspace.
- Choose `Settings` in the sidebar. `General` holds the name and the time zone.

## Driving it with verify-app

Preconditions:

- Mira is signed in and owns `Forma Studio`. Sam is signed in and is not in it.

- **Private workspace.** Run `create_workspace mira Private "Personal"`. `app see mira "You are all caught up"` finds the inbox. Then run `PRIVATE=$(workspace_of mira)`.
- **No people.** Run `app as mira goto "$PRIVATE/settings/members"`. `app see mira "This item is unavailable"` finds the refusal, and the settings have no `Teammates`.
- **Switch.** Choose the workspace name and pick the team. Run `app as mira goto "$PRIVATE/inbox"` and `choose mira "Personal, menu" "Forma Studio"`. `app see mira "Forma Studio"` finds the team’s name in the sidebar. Then run `TEAM=$(workspace_of mira)`.
- **Two tabs.** Run `app as mira goto "$TEAM/settings"`, `app as mira tab-new "$PRIVATE/settings"`, `app as mira fill "getByLabel('Name')" "My desk"` and `app as mira click "getByRole('button', { name: 'Save changes' })"`. `app see mira "by Mira Klein"` finds who saved it.
- **The other tab stays.** Run `app as mira tab-select 0` and `app as mira reload`. `app see mira "Forma Studio"` still finds the team, and `My desk` is nowhere on the page.
- **Outsider.** Run `app as sam goto "$TEAM/inbox"`. `app see sam "This item is unavailable"` finds the refusal, without the workspace’s name.
- **Same answer.** Run `app as sam --raw eval "document.querySelector('main').innerText"` there and again after `app as sam goto /w/00000000-0000-4000-8000-000000000000/inbox`. Both print the same text.
- **Proof.** Run `app proof sam workspaces/outsider` and `app proof mira workspaces/two-tabs`.

## Gotchas

- A new team opens on `Welcome`. A private workspace opens on `Inbox`.
- If the answer to `Create workspace` is lost and the form then changes, the next try says that an earlier try already created a workspace. Pressing the button again creates the second one.
- With one workspace, `/` opens it. With several, `/` opens the list.
