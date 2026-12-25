# Models

The workspace owner connects model endpoints with their own keys, tests them and picks the one that Ask will use. Nothing asks questions yet.

## Sub-features

- `connect` tests every model of a connection and saves it only if all of them pass.
- `reasons` says in plain words why a model failed, and keeps the draft and the stored connection.
- `address` refuses private and plain HTTP addresses, unless the operator allows their exact origin.
- `key` shows only that a key is stored, and asks for it again when the address changes.
- `pick` chooses the model that Ask uses. It stays picked through an edit and ends with its model.
- `owner-only` hides all of this from admins and members.

## How to get to it (user POV)

- Choose `Settings` in the sidebar, then `Models`. Only the workspace owner sees that row.
- `Add connection`, `Edit`, `Remove` and `Use for Ask` are on the `Models` screen.

## Driving it with verify-app

Preconditions:

- Mira owns `Forma Pages` and Ana is a member, as [Pages](pages.md) leaves them. `$BRAIN` holds its path.
- `up` and `doctor` print the address of the scripted models. Put it in `MODELS`, such as `MODELS=http://127.0.0.1:59025/v1`. Put `MODEL_KEY` from [the scripted models](../../../../apps/api/test/model-server.ts) in `KEY`. That file also says what each model does.

- **Open.** Run `app as mira goto "$BRAIN/settings"` and `app as mira click "getByRole('link', { name: 'Models' })"`. `app see mira "No models are connected"` finds the empty list.
- **Private address.** Run `app as mira click "getByRole('button', { name: 'Add connection' })"`, `app as mira fill "getByLabel('Name', { exact: true })" "Hosted"`, `app as mira fill "getByLabel('Address')" "https://10.0.0.1/v1"`, `app as mira fill "getByLabel('Key')" "$KEY"`, `app as mira fill "getByLabel('Model 1', { exact: true })" "needs-key"` and `app as mira click "getByRole('button', { name: 'Test and save' })"`. `app see mira "Runhall does not connect to this address"` finds the refusal, and the form keeps what was typed.
- **Unsuitable model.** Run `app as mira fill "getByLabel('Address')" "$MODELS"`, `app as mira click "getByRole('button', { name: 'Add another model' })"`, `app as mira fill "getByLabel('Model 2', { exact: true })" "ignores-tools"` and `app as mira click "getByRole('button', { name: 'Test and save' })"`. `app see mira "did not use the tool"` finds the reason below the second model.
- **Connect.** Run `app as mira click "getByRole('button', { name: 'Remove model 2' })"` and `app as mira click "getByRole('button', { name: 'Test and save' })"`. `app see mira "Hosted passed its test"` finds the result, with `Key stored` and `16,000 tokens` below it.
- **Pick.** Run `app as mira click "getByRole('button', { name: 'Use needs-key from Hosted for Ask' })"`, `app see mira "Ask now uses needs-key"` and `app as mira reload`. `app see mira "Used by Ask"` finds it again.
- **Another address.** Run `app as mira click "getByRole('button', { name: 'Edit Hosted' })"`, `app as mira fill "getByLabel('Address')" "https://models.example/v1"` and `app as mira click "getByRole('button', { name: 'Test and save' })"`. `app see mira "Enter the key again"` finds the refusal. Run `app as mira click "getByRole('button', { name: 'Cancel' })"`.
- **Not for Ana.** Run `app as ana goto "$BRAIN/settings"`. The screen has no `Models`. After `app as ana goto "$BRAIN/settings/models"`, `app see ana "This item is unavailable"` finds the refusal. Making her an admin changes neither.
- **Remove.** Run `app as mira click "getByRole('button', { name: 'Remove' })"`. `app see mira "stops answering"` finds the warning. Run `app as mira click "getByRole('button', { name: 'Remove connection' })"`, `app see mira "Hosted was removed"` and `app as mira reload`. `app see mira "No models are connected"` finds the empty list.
- **No key in the log.** `grep "$KEY" .local/verify/app.log` finds nothing.
- **Proof.** Run `app proof mira models/picked` after picking and `app proof ana models/refused`.

## Gotchas

- A snapshot of the form shows the key that was typed into it. Never use a real one here.
- `Test and save` can take a minute with a slow endpoint. The scripted models answer at once.
- An edit fills in the context windows that were found the first time. Empty a field to ask the endpoint again.
- An operator allows a private address with `PRIVATE_MODEL_ORIGINS`. `up` allows only the scripted models.
