# Models

The workspace owner connects model endpoints with their own keys, tests them and picks the default model that new [agents](agents.md) start on.

## Sub-features

- `connect` asks the endpoint before a connection is saved.
- `add-model` offers what the endpoint lists, takes any typed name, and adds a model only if it passes its test.
- `reasons` says in plain words why an endpoint or a model failed, and keeps what is stored.
- `icons` shows who made a model.
- `address` refuses private and plain HTTP addresses, unless the operator allows their exact origin.
- `key` shows only that a key is stored, and asks for it again when the address changes.
- `pick` chooses the default model for new agents and help with writing. It stays picked through an edit and ends when its model is removed. Existing agents and threads keep theirs.
- `budget` limits what one provider may use in a month, in US dollars if all its models report charges and in tokens otherwise. A budget in dollars names the models it leaves out. Without one the card says that nothing limits it.
- `person-budget` pauses everything that counts for one person, on every provider.
- `device` offers the models on a person’s own [devices](devices.md) beside these, for Only me threads. They are never the default and are in no list here.
- `other-provider` lets a thread that is paused for its budget or its model go on with another model.
- `owner-only` hides all of this from admins and members.

## How to get to it (user POV)

- Choose `Settings` in the sidebar, then `Models`. Only the workspace owner sees that row.
- `Add connection` is at the top of `Models`. `…` beside a connection has `Edit` and `Remove`. `Add model` is below its models, with a bin beside each one, and `Default model` picks the default. `Set budget` stands beside `Add model` once a connection has a model, and `Monthly budget` above it shows what was used.

## Driving it with verify-app

Preconditions:

- Mira owns `Forma Pages` and Ana is a member, as [Pages](pages.md) leaves them. `$BRAIN` holds its path.
- `up` and `doctor` print the address of the scripted models. Put it in `MODELS`, such as `MODELS=http://127.0.0.1:59025/v1`. Put `MODEL_KEY` from [the scripted models](../../../../apps/api/test/model-server.ts) in `KEY`.

- **Open.** Run `app as mira goto "$BRAIN/settings"` and `app as mira click "getByRole('link', { name: 'Models' })"`. `app see mira "No models are connected"` finds the empty list.
- **Private address.** Run `app as mira click "getByRole('button', { name: 'Add connection' })"`, `app as mira fill "getByLabel('Name', { exact: true })" "Hosted"`, `app as mira fill "getByLabel('Endpoint')" "https://10.0.0.1/v1"`, `app as mira fill "getByLabel('API key')" "$KEY"` and `app as mira click "getByRole('dialog').getByRole('button', { name: 'Add connection' })"`. `app see mira "Runhall does not connect to this address"` finds the refusal, and the form keeps what was typed.
- **Connect.** Run `app as mira fill "getByLabel('Endpoint')" "$MODELS"` and choose `Add connection` in the dialog again. `Add model` opens. `app see mira "Scripted: Works"` finds the first model of the endpoint.
- **Unsuitable model.** Run `app as mira fill "getByRole('combobox', { name: 'Models' })" "ignores"` and `app as mira click "getByRole('option', { name: 'ignores-tools' }).first()"`. `app see mira "did not use the tool"` finds the reason below the list.
- **Add.** Do the same with `needs-key`. `app see mira "needs-key passed its test"` finds the result, with `API key stored` above the model. `Add model` opens the list again, and `needs-key` is ticked there.
- **A real list.** Add a connection to `https://openrouter.ai/api/v1` without a key. Its list opens with icons and names. Searching for `claude sonnet` narrows it. Close it and remove the connection.
- **Pick.** Run `app as mira click "getByLabel('Default model')"`, `app as mira click "getByRole('option', { name: 'needs-key · Hosted' })"`, `app see mira "New agents now start on needs-key"` and `app as mira reload`. `app see mira "needs-key · Hosted"` finds it again.
- **Budget.** `app see mira "Nothing limits it until you set a budget"` finds the state without one. Run `set_budget mira Hosted "0"`. `app see mira "Enter an amount above zero"` finds the refusal, and the dialog stays open. Run `app as mira click "getByRole('button', { name: 'Cancel' })"`. Then run `use_model steps-4-every-2000` and `helper ana`, let Ana ask something and wait for its first step. Run `set_budget mira steps-4-every-2000 "0.0001"`. `app see mira "The budget of steps-4-every-2000 is saved"` finds the result, and `Monthly budget` shows what was used of it, with `Used up`. `app see ana "steps-4-every-2000 has used its budget"` finds why her question paused. `Continue` says the same, and neither names the amount. Run `set_budget mira steps-4-every-2000 ""`. `app see mira "steps-4-every-2000 has no budget now"` finds the result, and her `Continue` finishes. The steps, `helper` and `ask` are in [Conversations](conversations.md).
- **Another provider.** Let Ana ask something new, wait for its first step and run `set_budget mira steps-4-every-2000 "0.0001"` again. Once her question is paused, leave the budget as it is, press the model in her message box, pick a model of Hosted and choose `Continue`. The question finishes, the box names the new model, and it is no button any more. `app see ana "You continued."` finds the line that says why it had paused. Delete her agent in its settings and remove the connection of `steps-4-every-2000`, so that the next steps start without them.
- **Budget of a person.** Let Ana ask `steps-4-every-2000` something and wait for its first step. Run `set_weekly_budget mira "$BRAIN" "Ana Rivera" "0.0001"`. `app see ana "Ana Rivera has used their budget for this week"` finds why her question paused, with whom to ask and nothing about another model. `Continue` and **Ask AI** on a page say the same. The model in her message box is no button. Mira can still ask the same shared agent. Run `set_weekly_budget mira "$BRAIN" "Ana Rivera" ""`, and her `Continue` finishes.
- **Without charges.** Run `set_budget mira Hosted "1"`, then add `steps-1-unpriced` to it. `app see mira "Usage of steps-1-unpriced does not count"` finds the note. `Set budget` now asks for tokens and says which budget it replaces. **Set budget** of a person in dollars names the same model, and in tokens it does not.
- **Another address.** Run `choose mira "Actions for Hosted" "Edit"`, `app as mira fill "getByLabel('Endpoint')" "https://models.example/v1"` and `app as mira click "getByRole('button', { name: 'Save changes' })"`. `app see mira "Enter the key again"` finds the refusal. Run `app as mira click "getByRole('button', { name: 'Cancel' })"`.
- **Not for Ana.** Run `app as ana goto "$BRAIN/settings"`. The screen has no `Models`. After `app as ana goto "$BRAIN/settings/models"`, `app see ana "This item is unavailable"` finds the refusal. Making her an admin changes neither.
- **Remove.** Run `choose mira "Actions for Hosted" "Remove"`. `app see mira "stored key"` finds the warning. Run `confirm mira "Remove connection"`, `app see mira "Hosted was removed"` and `app as mira reload`. `app see mira "No models are connected"` finds the empty list.
- **No key in the log.** `grep "$KEY" .local/verify/app.log` finds nothing.
- **Proof.** Run `app proof mira models/picked` after picking, `app proof mira models/budget` and `app proof ana models/refused`.

## Gotchas

- A snapshot of the form shows the key that was typed into it. Never use a real one here.
- Testing a model can take a minute with a slow endpoint. The scripted models answer at once.
- OpenRouter lists its models to everyone, so a wrong key there shows up only when a model is tested.
- An operator allows a private address with `PRIVATE_MODEL_ORIGINS`. `up` allows only the scripted models.
