# Installation

The first person to confirm an email address runs the installation. After that, only invited people can create an account, until that admin opens sign-ups to everyone.

## Sub-features

- `first-admin` makes the first confirmed account the admin.
- `invite-only` turns away anyone without an invitation once the installation has an admin.
- `open-sign-ups` lets the admin open and close sign-ups.
- `admin-only` hides installation settings from everyone else.

## How to get to it (user POV)

- Open `/sign-up` on a new installation.
- Choose `Installation settings` at the bottom of `Settings` in any workspace.
- Choose `Installation settings` under the list on `Your workspaces`.

## Driving it with verify-app

Preconditions:

- `app doctor` reports `{"signUps":"first"}`.
- The helpers in the [baseline](README.md#baseline) are defined.

- **First visit.** Open the sign-up screen. Run `app as mira open /sign-up`. `app see mira "you become its admin"` finds the notice.
- **First account.** Sign up and create a workspace. Run `sign_up mira "Mira Klein" "$MIRA"`, `app see mira "You will be the owner"`, `create_workspace mira Team "Forma Studio"` and `app see mira "Welcome to Forma Studio"`. `app doctor` now reports `{"signUps":"invited"}`.
- **No invitation.** Visit as someone else. Run `app as sam open /sign-up`. `app see sam "You need an invitation"` finds the heading, and there is no form.
- **No link either.** Run `app as sam goto /sign-in`. `app see sam "Open the link in your invitation"` finds the hint in place of `Create an account`.
- **Settings.** Choose `Installation settings` in Mira’s list. Run `app as mira goto /workspaces` and `app as mira click "getByRole('link', { name: 'Installation settings' })"`. `app see mira "Sign-ups are by invitation"` finds the setting.
- **Open sign-ups.** Choose it and confirm. Run `app as mira click "getByRole('button', { name: 'Open sign-ups' })"` and `app as mira click "getByRole('dialog').getByRole('button', { name: 'Open sign-ups' })"`. `app see mira "Sign-ups are open"` finds the new state.
- **Second view.** Sam can now sign up. Run `sign_up sam "Sam Stone" "$SAM"`. `app see sam "Create workspace"` finds the first screen after sign-in.
- **Not the admin.** Run `app as sam goto /installation`. `app see sam "This item is unavailable"` finds the refusal.
- **Close again.** Run `app as mira click "getByRole('button', { name: 'Require an invitation' })"`. `app see mira "Sign-ups are by invitation"` finds the setting, and `app doctor` reports `{"signUps":"invited"}`.
- **Proof.** Run `app proof mira installation/closed` and `app proof sam installation/refused`.

## Gotchas

- Someone who signed up in time but confirms after the installation got its admin sees `You need an invitation`, both on the link and when signing in.
- Signing up does not claim the installation. Confirming the address does. Until then a second person can still sign up first.
- Installation settings give no access to anyone’s workspace.
- Only a new database can show `first`. Run `app down` and `app up` to get one.
