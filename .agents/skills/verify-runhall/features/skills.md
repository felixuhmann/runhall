# Skills

A skill says how one kind of task is done, with the files that belong to it. People write one, upload one or install one from GitHub, switch it on for agents and start it with `/`. Agents load one when a task needs it. Every change is a version.

## Sub-features

- `write` makes a skill by hand, with files. Leaving asks first once something was written.
- `upload` shows what is in a zip, a folder or a `SKILL.md` before it is installed.
- [Plugins and server skills](connections.md) use the same picker and list.
- `requires` names the servers a skill needs. Open a skill or type its slash command to connect your account. On the Agents tab, check the account the agent uses, including a public agent’s workspace default. A person who cannot edit the agent sees whom to ask.
- `github` shows what is behind a link, marks scripts and installs the commit it showed.
- `update` looks for a newer commit, shows what changes and applies it when someone says so.
- `team`, `mine` and `one-agent` decide who sees it and who works with it. The last two can become a team skill, not the other way round.
- `agents` switches it on for one agent or for every agent. The settings of an agent do the same.
- `load` lets an agent read a switched-on skill, and `find` lets it search the other team skills.
- `slash` starts one with `/` and its name, also one that the agent does not have.
- `edit`, `versions` and `restore` add versions. Two people who edit at once both keep their text.
- `copy` makes a skill of its own, also from one that stays as it is on GitHub.
- `learned` marks a skill that an agent wrote. A public agent keeps it to itself until someone chooses `Make team skill`. [Agents](agents.md) says how it learns.
- `archive` takes it out of use. `Bring back` undoes it.
- `download` saves the folder as a zip.

## How to get to it (user POV)

- Choose `Connections` in the sidebar, above `Settings`. It opens on `Skills`, with `Team`, `Mine`, `For one agent` and `Archived` below each other. `Add skill` at the top right leads to `From GitHub`, `Upload` and `Write`.
- A skill has the tabs `Skill`, `Agents` and `Versions`, and `Download` at the top right. `Make a copy`, `Make team skill` and `Archive skill` stand at the end of `Skill`.
- In a message box, type `/` or choose the button with the slash. Arrow keys move, Enter or Tab takes one, Escape closes the list.
- Under a message, `Started weekly-report, version 1` leads to the skill. `Used 1 skill` opens to what the agent loaded.

## Driving it with verify-app

Preconditions:

- Mira owns the workspace at `$BRAIN` and Ana is a member. `use_model` from [Conversations](conversations.md) and `tell` and `tab` from [Agents](agents.md) run in the same shell. Start with `use_model skilled`. It loads a skill for `load weekly-report`, reads a file for `load weekly-report file references/format.md`, searches for `find report`, and answers with the words in “…” after `Say` in what it read last.
- `GITHUB` holds the address that `app up` prints. It stands in for GitHub. A `PUT` with files by path makes a commit on a branch. A path that ends with `*` can be executed.

```sh
push() { curl -sX PUT "$GITHUB/acme/skills/main" --json "$1"; }
```

- **Write.** Run `app as mira goto "$BRAIN/connections/skills/new/write"`. Fill `Name` with `weekly-report` (its label needs `{ exact: true }`), `Description` with `Writes the weekly report` and `Instructions` with `Say “First draft”.` Fill `Name of a new file` with `references/format.md`, choose `New file`, write into it and close it. Choose `Upload` above the form. `app see mira "Leave without saving?"` finds the question. Choose `Keep editing`, then `Add skill`. `app see mira "weekly-report is ready"` finds the notice.
- **Switch on.** Make an agent `Helper` as Mira, as [Agents](agents.md) says, and keep its path in `HELPER`. On the skill, run `tab mira Agents` and `app as mira click "getByRole('switch', { name: 'Helper' })"`. `$HELPER/settings` has the skill checked.
- **Slash.** On `$HELPER`, type `/week` with the keyboard and press Enter. The box says `/weekly-report `. Type `for June` right away and send. `app see mira "First draft"` finds the answer and `app see mira "Started weekly-report, version 1"` the skill. Do the same on a phone with the slash button. Right after opening the page, `/week` and Enter say `Loading skills` and send nothing.
- **Find it.** Press Command or Control and K and type `weekly report june`. The thread is there. Words that only stand in the instructions of the skill find no thread.
- **Edit.** Change the instructions to `Say “Second draft”.`, fill `What changed` and choose `Save changes`. `app see mira "Saved as version 2"` finds the notice. In the same thread, `tell mira "load weekly-report"` answers `Second draft`. The first message still says version 1.
- **Conflict.** Open the skill as Mira and Ana. Save as Ana. Change something as Mira and save. `app see mira "Someone else changed this skill"` finds the alert, and her text is still there. `Save over it` saves it as another version.
- **One name twice.** Write `notes` as Ana with `Mine`, then `notes` as Mira with `Team`. Ana’s `/no` lists both, with `Mine` and `Team` beside them. The one she chooses is the one that `Started notes, version 1` leads to.
- **With an agent.** Run `use_model teammate` and create the public agents Research and Finance. In Research, choose Finance with `@`, then type `/week`, choose the skill and send. The message keeps both names and `Started weekly-report, version 1` stands under it. The thread of the task in Finance has no such line. Go back to `use_model skilled` afterwards.
- **Copy of an agent.** Switch a Team and a Mine skill on for a private agent, then choose `Copy as public agent`. The copy has the team skill only, and its `/` does not offer Mine. The private agent keeps both.
- **With approval.** Set `Hand work to agents` to Ask in the `Tools` tab of Research, with `use_model teammate`. Start a skill with `/` whose instructions tell the agent to hand work over. The card still appears, and nothing is handed over before `Allow once`. The answer after the decision still has the version of the skill that the question began with, also when someone edited it meanwhile.
- **Restore.** Run `tab mira Versions` and `app as mira click "getByRole('button', { name: 'Restore version 1' })"`. `app see mira "Version 1 is back as version 4"` finds the notice, and the next answer says `First draft`.
- **GitHub.** Run `push '{"invoices/SKILL.md":"---\nname: invoices\ndescription: Checks invoices\n---\nSay “Checked”.","invoices/scripts/check.sh*":"echo ok","broken/SKILL.md":"Nothing"}'`. In `From GitHub`, fill `Link` with `https://github.com/acme/skills` and choose `Show skills`. `invoices` lists `scripts/check.sh` as `Script`, `broken` says why it cannot be installed, and nothing is in the list of skills yet. Turn on `invoices` and choose `Install skill`.
- **Update.** Push other instructions for `invoices`. The skill stays as it is. Choose `Look for updates`, then `See what changes`. The dialog has scripts first. Push again and let Ana choose `Look for updates` while the dialog is open. It keeps its commit and its text. `Not now` changes nothing. `Apply update` makes version 2 with what the dialog showed. A file that only became executable says `Now executable`.
- **Refusals.** `https://github.com/acme/missing` says that there is no public repository or branch. A file that is no zip says that it is damaged. A second `invoices` says that another skill has the name. None of them adds anything to the list.
- **Mine.** As Ana, write `my-notes` with `Mine`. Her list and her `/` have it. Mira’s have not, although she owns the workspace, and its address gives her `This item is unavailable`. In `Agents`, the switch of a public agent is off and locked, and says `A public agent uses no skill that is only yours.`
- **One agent.** As Ana, make the private agents Payroll and Cleo. In the settings of Payroll choose `Add skill` under `Skills`, then `Write`. `One agent` and Payroll are chosen already. Name it `payslips` with `Say “Payslip method”.` The page says `Only for Payroll`, and so does the list under `For one agent`. In the settings of Payroll the skill is on and locked. With `use_model skilled`, `load payslips` works in Payroll. In Cleo it says that there is no such skill, `/` does not offer it, and `Agents` on the skill names only Payroll. As Mira, make a public agent Desk and add `tickets` for it. Ana reads it and starts it with `/`, but has no `Save changes`, `Archive skill` or `Restore`, and reads who changes it. `One agent` offers her no Desk.
- **Archive.** Choose `Archive skill` on `invoices` and `confirm mira "Archive skill"`. It moves to `Archived`, `/` no longer offers it, and a thread that used it still names it. `Bring back` switches it on again where it was. With unsaved text, `Archive skill` first asks `Leave without saving?`. When Ana archives a skill that Mira is writing in, her text stays on screen, and she can save it after `Bring back`.
- **Proof.** Run `app proof mira skills/offer`, `app proof mira skills/changes`, `app proof mira skills/thread`, `app proof mira skills/versions`, `app proof ana skills/mine` and `app proof ana skills/slash-phone`.

## Gotchas

- Opening a GitHub skill looks for a newer commit when the last look is over an hour old. `Look for updates` always looks.
- A commit that changes nothing in the folder of the skill is no update.
- Switching a skill on for an agent saves a new version of that agent.
- A run keeps the versions it began with, so an edit counts from the next message on, not during the work.
- Three equal calls in a row are taken for a loop, so ask `skilled` to load the same thing at most twice.
