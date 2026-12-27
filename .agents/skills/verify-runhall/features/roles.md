# Roles

The owner groups people into roles, such as Finance, and opens pages to a role instead of to each person. A role decides what its people can read. Owner, admin and member still decide what someone can change.

## Sub-features

- `create` adds a role.
- `use` opens a page to a role.
- `edit` renames a role or changes its people, and their pages follow right away.
- `delete` removes a role. Its people stay in the workspace. A role that an agent reads with or is edited by cannot be deleted.
- `reads-every-page` lets the people of a role, and every agent that reads with it, read all pages like the owner.

## How to get to it (user POV)

- Choose `Settings` in the sidebar, then `Roles`. The owner sees `New role`, and `…` beside a role has `Edit` and `Delete`.
- On a page, choose `Visibility`, then `Selected roles and people`, then a role.
- `Teammates` shows the roles of each person beside owner, admin or member.

## Driving it with verify-app

Preconditions:

- Mira owns `Forma Pages`, Ana is a member of it, and `$BRAIN` and `$PAGE` hold their paths, as [Pages](pages.md) leaves them.

- **Create.** Run `app as mira goto "$BRAIN/settings/roles"`, `app as mira click "getByRole('button', { name: 'New role' })"`, `app as mira fill "getByRole('dialog').getByLabel('Name')" "Finance"`, `app as mira click "getByRole('dialog').getByRole('option', { name: /Ana Rivera/ })"` and `app as mira click "getByRole('button', { name: 'Create role' })"`. `app see mira "Finance is ready to use"` finds the notice.
- **Use.** Run `app as mira goto "$PAGE"`, `app as mira click "getByRole('button', { name: 'Visibility' })"`, `app as mira click "getByRole('combobox', { name: 'Who can read this page' })"` and `app as mira click "getByRole('option', { name: 'Selected roles and people' })"`. If Ana is still chosen, choose her once more to take her out. Run `app as mira click "getByRole('option', { name: /^Finance/ })"`. `app see mira "Only Finance and Mira Klein"` finds the new readers.
- **Second view.** Run `app as ana goto "$PAGE"`. She reads the page. Run `app as ana goto "$BRAIN/settings/members"`. `app see ana "Member, Finance"` finds her roles.
- **A member’s view.** Run `app as ana goto "$BRAIN/settings/roles"`. `app see ana "Only the owner can change roles"` finds the note, without `New role` and without a menu beside Finance.
- **Edit.** Run `app as mira goto "$BRAIN/settings/roles"`, `choose mira "Actions for Finance" "Edit"`, `app as mira click "getByRole('dialog').getByRole('option', { name: /Ana Rivera/ })"` and `app as mira click "getByRole('button', { name: 'Save' })"`. `app see mira "Nobody yet"` finds the empty role. After `app as ana goto "$PAGE"`, `app see ana "This item is unavailable"` finds the refusal.
- **Delete.** Run `choose mira "Actions for Finance" "Delete"` and `confirm mira "Delete role"`. `app see mira "No roles yet"` finds the empty screen. After `app as mira goto "$PAGE"`, `app see mira "Only Mira Klein"` finds that the page did not open to everyone.
- **Reads every page.** In `New role` or `Edit`, run `app as mira click "getByRole('switch', { name: 'Reads every page' })"` and save. A page that is open to nobody else now opens for Ana.
- **Held by an agent.** Give a [public agent](agents.md) the role and choose `Delete`. The refusal names the agent, and the role stays. Under the role the list says `<agent> reads with it` and `Its people can edit <agent>`, for the agents the person can see.
- **Proof.** Run `app proof mira roles/deleted` and `app proof ana roles/unavailable`.

## Gotchas

- Admins see roles but cannot change them, and cannot read a page through a role they are not in.
- Two roles cannot have the same name, whatever the capital letters.
- Someone removed from the workspace leaves their roles. Inviting them again does not bring those back.
