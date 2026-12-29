# Projects and objectives

A project is work with an outcome and an end, such as `Mobile launch`. Everyone in the workspace sees and changes every project. It has a summary, a lead, a status, days, milestones, links and a page as its home, and it shows how many of its issues are done. An update says how it stands. An objective is a goal that several projects serve.

## Sub-features

- `create` adds a project from a dialog, together with the page that is its home.
- `table` lists every project with status, customer, lead, progress, milestones, issues and target day. `Filter` picks a status. `My projects` has those someone leads.
- `overview` has the summary, the progress, the home page, the links, the properties and the activity.
- `customer` is one [company](sales.md) or none, and that of all issues in the project. Without one each issue can have that of its deal or its own. The project names its main contact.
- `deals` below the properties are those [won](sales.md) into the project or linked to it, with their values.
- `properties` are `Status`, `Lead`, `Customer`, `Start` and `Target`. They apply at once, each alone. When someone else was faster, nothing is saved and the screen says so.
- `dialogs` for the name, the summary, a milestone and a link ask before words are lost. After a refusal they show the value as it is now, and `Save` replaces only that one.
- `milestones` stand in the order of their days, each with a bar.
- `links` lead to pages and web addresses. A page that someone may not open is not there for them.
- `issues` is the list or board of [issues](issues.md) in this project. What someone adds there is in it too.
- `assign` gives an issue one project, and a milestone of that project.
- `progress` counts done issues of all that are not canceled or duplicates. A milestone is done when it has issues and all are closed.
- `trash` takes a project away for up to 30 days and restores it with its issues. Its page stays. An agent can do both, as [Sales](sales.md) shows.
- `updates` say On track, At risk or Off track in a few words, with author and day. Nobody changes or deletes one. The newest is the health.
- `at-risk` lists the open projects whose newest update says At risk or Off track.
- `objectives` have an owner, a status, days, a home, updates and the projects that serve them. Progress counts completed projects of all that are not canceled.
- `search` finds a project and an objective by its name and summary.
- `agents` find, read, create and change projects and objectives, post updates, and put issues into projects.
- `leaving` counts the open projects and objectives of whoever goes, then clears their lead and owner.

## How to get to it (user POV)

- Choose `Projects` in the sidebar, then `All`, `My projects`, `At risk` or `Objectives`. `Trash` is at the bottom and holds both kinds.
- `New project` is at the top. Choose a row to open a project.
- `Overview`, `Issues` and `Updates` are tabs under the name. An objective has no `Issues`. The pencil beside the name and the summary changes them.
- `Add milestone` and `Add link` stand beside their lists. `…` beside a milestone has `Edit` and `Delete`. `✕` beside a link asks, then removes it.
- `Copy link` and `…` with `Move to Trash` are at the top of `Overview`.
- `Write update` is at the top of a project and an objective. `All updates` beside the latest one opens the tab.
- `New objective` is at the top of `Objectives`. `Add project` stands above its projects, and `…` beside one has `Remove from objective`. `Objectives` in the properties of a project lead back.
- `Customer` in the properties opens a list with a box to find or create a company. The arrow beside it opens the company.
- An issue has `Project` and `Milestone` in its properties and in `New issue`, and `Project…` in its `…` menu. Several selected issues get a project together.

## Driving it with verify-app

Preconditions:

- Mira and Ana are signed in and share `$WORK`, as in [Issues](issues.md), whose `set_property` is used here too.

- **Create.** Run `app as mira goto "$WORK/projects"`, `app as mira click "getByRole('button', { name: 'New project' }).first()"`, `app as mira fill "getByLabel('Name')" "Mobile launch"`, `app as mira fill "getByLabel('Summary')" "The app is in both stores"` and `app as mira click "getByRole('button', { name: 'Create project' })"`. Run `PROJECT=$(app as mira --raw eval "location.pathname" | tr -d '"')`. `app see mira "This page is empty."` finds the home page.
- **One home.** Run `app as ana goto "$WORK/projects"`. The table has one row. In `Company brain` there is one page `Mobile launch`, and `Relations` below it names the project. Write in that page as Ana: `Home page` on the project shows it to Mira within 5 seconds.
- **Plan.** Run `set_property mira Status "In progress"` and `set_property mira Lead "Ana Rivera"`. Run `app as mira click "getByRole('button', { name: 'Add milestone' })"`, fill `Name` with `Beta` and `Day` with `2027-01-08`, and press Enter. `app as ana goto "$PROJECT"` and `app see ana "Beta"` find it. `My projects` has the project for Ana and not for Mira.
- **Customer.** Run `app as mira click "getByRole('button', { name: /^Customer: / })"`, fill the box with `Northstar` and press Enter. `app see ana "Northstar"` finds it on the project. Move the company to Trash: the project has `No customer`. Restore it: the project has it again.
- **Two at once.** Open `Edit summary` as Mira and write something. Change the summary as Ana, then choose `Save` as Mira: nothing is saved, and the dialog says `It is now “…”.` Change it once more as Ana: `Save` is refused again. The next `Save` goes through. Delete a milestone as Ana while Mira edits it: the dialog says so and has no `Save`.
- **Words that stay.** Press `c` in `Issues` of the project as Mira and fill `Title`. Move the project to Trash as Ana: the dialog says so within 5 seconds, has `Project: No project` and still creates the issue.
- **Issues.** Run `app as mira click "getByRole('tab', { name: 'Issues' })"` and `app as mira press c`. The dialog has `Project: Mobile launch`. Fill `Title` and create it. Open it and run `set_property mira Milestone "Beta"`. `app see ana "0 of 1 issue"` finds it on the overview.
- **Progress.** Run `set_property mira Status Done` on the issue. `app see ana "1 of 1 milestone"` finds it, and the project stays `In progress`.
- **Hidden page.** Restrict a page as Mira so that Ana cannot open it, and add it to the project with `Add link`. Mira sees its title under `Links`. `app as ana --raw eval "document.body.innerText"` has neither the title nor a number that counts it.
- **Search.** Run `app as ana press ControlOrMeta+k` and `app as ana type "both stores"`. `app see ana "The app is in both stores"` finds the project under `Projects`.
- **Health.** Run `app as mira goto "$PROJECT"`, `app see mira "No update yet"` and `app as mira click "getByRole('button', { name: 'Write update' })"`. Choose `At risk` in `Health`, fill `Update` and choose `Post update`. `app as ana goto "$WORK/projects?view=at-risk"` has the project with `At risk`, `Mira Klein` and today. Set the project to `Completed`: it leaves `At risk`, and its own page keeps the update.
- **Objective.** Run `app as mira goto "$WORK/projects/objectives"`, choose `New objective`, fill `Name` with `Ten paying teams` and create it. `Status` is `Active`, and `Progress` says `No projects to count`. Add two projects with `Add project`. The one at risk has its health, author and day there too. Complete both as Ana: Mira sees `2 of 2 projects`, and `Status` stays `Active`. Cancel one: it says `1 of 1 project` and still lists both.
- **Agent.** With `use_model follows`, `tell mira 'Calls: [[{"name":"create_project","input":{"kind":"project","name":"Billing v2","lead":"Ana"}}],[{"name":"find_projects","input":{"kind":"project","words":"billing"}}]]'`. Open `Created 1 project` and the line below it, then `Open Billing v2`. The activity names the agent. Set `Change projects` to `Ask` in the `Tools` tab and send a `change_project` with the ID from the address: the card has the value before and after. Change the same thing as Ana, then allow it: nothing is saved. Send `post_update` with `kind`, the ID as `id`, `health` and `text`: `Latest update` names the agent and has `Open thread`. Under `Ask` its card has `Readers`.
- **Trash.** Run `choose mira "More actions" "Move to Trash"` and `confirm mira "Move to Trash"`. The issue says `No project`, and the page is still in `Company brain`. `Restore` in the Trash of `Projects` brings back the project with its issue and the milestone.
- **Proof.** Run `app proof mira projects/overview` and `app proof ana projects/hidden`.

## Gotchas

- The home page and the project have names of their own after the start. Renaming one leaves the other.
- Two projects can have one name. Nothing marks them.
- Another project clears the milestone of an issue.
- `Filter` has no `Project` inside a project.
- A dialog that saves has no `Close`, and Escape does nothing until the answer is there.
- `Updates` loads again when the project brings a newer update, so up to 5 seconds later.
- An update has no `Edit` and no `Delete`. Post another one to correct it.
- `In progress` of an objective reads `Active`.
- A project that is completed or canceled is never under `At risk`.
- `100 %` means that nothing is left. Less than that is rounded down, and a project without issues shows `0 %`.
- `Copy link`, `…` and `Write update` are on `Overview` and `Updates`, not on `Issues`.
- An issue that was opened from a project leads back to `All` once that project is in Trash, with the same grouping and layout.
- An issue whose project is in Trash shows `No project`. Choosing that again changes nothing, and a restore brings the project back.
- The activity says nothing of links and milestones.
