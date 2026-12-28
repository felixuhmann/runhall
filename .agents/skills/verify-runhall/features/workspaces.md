# Workspaces

A person can own or join several workspaces. Each has its own people and settings, and nothing crosses between them.

## Sub-features

- `create` makes a workspace, owned by its creator.
- `switch` moves between workspaces, and two tabs can stay in two of them.
- `edit` changes the name, the time zone and the prefix of [issues](issues.md), and records who saved last.
- `delete` removes a workspace and everything in it, for everyone.
- `isolation` gives outsiders the same answer as a workspace that does not exist.

## How to get to it (user POV)

- Sign in without a workspace. `Create workspace` opens on its own.
- Choose the workspace’s initials at the top of the sidebar, then `Create workspace` or another workspace.
- Choose `Settings` in the sidebar. `General` holds the name, the time zone, the issue prefix and the danger zone.

## Driving it with verify-app

Preconditions:

- Mira is signed in and owns `Forma Studio`. Sam is signed in and is not in it.

- **Second workspace.** Run `create_workspace mira "Juniper"`. `app see mira "Welcome to Juniper"` finds the welcome. Then run `JUNIPER=$(workspace_of mira)`.
- **Switch.** Run `app as mira goto "$JUNIPER/inbox"` and `choose mira "Juniper, menu" "Forma Studio"`. `app see mira "Forma Studio"` finds the name in the sidebar. Then run `FORMA=$(workspace_of mira)`.
- **Two tabs.** Run `app as mira goto "$FORMA/settings"`, `app as mira tab-new "$JUNIPER/settings"`, `app as mira fill "getByLabel('Name')" "My desk"` and `app as mira click "getByRole('button', { name: 'Save changes' })"`. `app see mira "by Mira Klein"` finds who saved it.
- **The other tab stays.** Run `app as mira tab-select 0` and `app as mira reload`. `app see mira "Forma Studio"` still finds the first workspace, and `My desk` is nowhere on the page.
- **Outsider.** Run `app as sam goto "$FORMA/inbox"`. `app see sam "This item is unavailable"` finds the refusal, without the workspace’s name.
- **Same answer.** Run `app as sam --raw eval "document.querySelector('main').innerText"` there and again after `app as sam goto /w/00000000-0000-4000-8000-000000000000/inbox`. Both print the same text.
- **Proof.** Run `app proof sam workspaces/outsider` and `app proof mira workspaces/two-tabs`.
- **Delete.** Run `app as mira goto "$JUNIPER/settings"` and `app as mira click "getByRole('button', { name: 'Delete workspace' })"`. `Delete workspace` in the dialog stays disabled until `app as mira fill "getByRole('alertdialog').getByRole('textbox')" "My desk"`. Then run `confirm mira "Delete workspace"` and `app as mira goto "$JUNIPER/inbox"`. `app see mira "This item is unavailable"` finds the refusal.

## Gotchas

- A new workspace opens on `Welcome`.
- If the answer to `Create workspace` is lost and the form then changes, the next try says that an earlier try already created a workspace. Pressing the button again creates the second one.
- With one workspace, `/` opens it. With several, `/` opens the list.
