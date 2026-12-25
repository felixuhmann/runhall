import { zodResolver } from "@hookform/resolvers/zod";
import { can, endpoints, MODEL_LIMIT, saveConnectionInput } from "@company/shared";
import type { AskModel, ModelConnection, ModelSettings } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { Send } from "lucide-react";
import { useState } from "react";
import { useFieldArray, useForm } from "react-hook-form";
import type { z } from "zod";
import { Confirm } from "@/components/confirm";
import { ErrorText, Loaded, Notice, Unavailable } from "@/components/feedback";
import { Heading } from "@/components/heading";
import { BackLink, Panel } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { call } from "@/lib/api";
import { explain, explainModel } from "@/lib/messages";
import { modelsQuery, useChange } from "@/lib/queries";
import { useShell } from "@/routes/shell";

export function Models() {
  const { workspace } = useShell();
  return can(workspace, "models.manage") ? <ManageModels /> : <Unavailable workspace={workspace} />;
}

/** The connection in the form. A new one gets its ID here, so that trying again saves it once. */
interface Draft {
  id: string;
  stored?: ModelConnection;
}

function ManageModels() {
  const { workspace } = useShell();
  const query = useQuery(modelsQuery(workspace.id));
  const [draft, setDraft] = useState<Draft>();
  const [notice, setNotice] = useState("");
  if (draft) {
    return (
      <ConnectionForm
        draft={draft}
        onCancel={() => {
          setDraft(undefined);
        }}
        onSaved={(name) => {
          setDraft(undefined);
          setNotice(`${name} passed its test and is saved.`);
        }}
      />
    );
  }
  return (
    <>
      <BackLink to={`/w/${workspace.id}/settings`}>Settings</BackLink>
      <Loaded query={query}>
        {(settings) => (
          <ConnectionList
            settings={settings}
            notice={notice}
            onNotice={setNotice}
            onEdit={(next) => {
              setNotice("");
              setDraft(next);
            }}
          />
        )}
      </Loaded>
    </>
  );
}

function ConnectionList({
  settings: { connections, ask },
  notice,
  onNotice,
  onEdit,
}: {
  settings: ModelSettings;
  notice: string;
  onNotice: (notice: string) => void;
  onEdit: (draft: Draft) => void;
}) {
  const { workspace } = useShell();
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <Heading title="Models" workspace={workspace.name} />
          <p className="mt-3 text-muted">
            Connect the models you want to use and choose the one that answers questions in Ask.
          </p>
        </div>
        <Button
          onClick={() => {
            onEdit({ id: crypto.randomUUID() });
          }}
        >
          Add connection
        </Button>
      </div>
      {notice ? <Notice>{notice}</Notice> : null}
      {connections.length > 0 ? (
        <>
          {ask ? null : (
            <p className="mt-6 text-nav text-warning">Ask has no model yet. Choose one below.</p>
          )}
          <ul className="mt-10 border-t border-border">
            {connections.map((connection) => (
              <ConnectionItem
                key={connection.id}
                connection={connection}
                asked={ask?.connectionId === connection.id ? ask.model : null}
                onEdit={() => {
                  onEdit({ id: connection.id, stored: connection });
                }}
                onNotice={onNotice}
              />
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-10 border-t border-border pt-10 text-muted">No models are connected.</p>
      )}
    </>
  );
}

function ConnectionItem({
  connection: { id: connectionId, name, address, hasKey, models },
  asked,
  onEdit,
  onNotice,
}: {
  connection: ModelConnection;
  /** The model that Ask uses, if it is one of these. */
  asked: string | null;
  onEdit: () => void;
  onNotice: (notice: string) => void;
}) {
  const { workspace } = useShell();
  const workspaceId = workspace.id;
  const pick = useChange(workspaceId, (input: AskModel) =>
    call(endpoints.setAskModel, { workspaceId }, input),
  );
  const remove = useChange(workspaceId, () =>
    call(endpoints.removeConnection, { workspaceId, connectionId }, null),
  );
  return (
    <li className="border-b border-border py-6">
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-2">
        <div className="min-w-0">
          <h2 className="text-heading wrap-anywhere">{name}</h2>
          <p className="mt-0.5 text-sm text-muted wrap-anywhere">
            {address} · {hasKey ? "Key stored" : "No key"}
          </p>
        </div>
        <div className="flex flex-wrap gap-x-5">
          <Button variant="link" aria-label={`Edit ${name}`} onClick={onEdit}>
            Edit
          </Button>
          <Confirm
            trigger="Remove"
            title={`Remove ${name}?`}
            body={
              asked === null
                ? "Its models and its stored key are deleted."
                : `Ask uses ${asked} from this connection and stops answering until you choose another model. Its stored key is deleted.`
            }
            action="Remove connection"
            mutation={remove}
            onDone={() => {
              onNotice(`${name} was removed.`);
            }}
          />
        </div>
      </div>
      <ul className="mt-4 grid gap-2">
        {models.map(({ name: model, contextWindow }) => (
          <li key={model} className="flex flex-wrap items-center justify-between gap-x-8 gap-y-1">
            <span className="min-w-0 text-nav wrap-anywhere">
              {model}
              <span className="ml-3 text-sm text-muted">
                {contextWindow === null
                  ? "Context window unknown"
                  : `${contextWindow.toLocaleString("en")} tokens`}
              </span>
            </span>
            {model === asked ? (
              <span className="flex min-h-8 items-center text-nav font-semibold">Used by Ask</span>
            ) : (
              <Button
                variant="link"
                aria-label={`Use ${model} from ${name} for Ask`}
                pending={pick.isPending}
                onClick={() => {
                  pick.mutate(
                    { connectionId, model },
                    {
                      onSuccess: () => {
                        onNotice(`Ask now uses ${model} from ${name}.`);
                      },
                    },
                  );
                }}
              >
                Use for Ask
              </Button>
            )}
          </li>
        ))}
      </ul>
      {pick.error ? <ErrorText>{explain(pick.error)}</ErrorText> : null}
    </li>
  );
}

const newModel = { name: "", contextWindow: null };
const textOrNull = (value: string | null) => value?.trim() || null;
const numberOrNull = (value: string | number | null) =>
  value === null || value === "" ? null : Number(value);

function ConnectionForm({
  draft: { id: connectionId, stored },
  onCancel,
  onSaved,
}: {
  draft: Draft;
  onCancel: () => void;
  onSaved: (name: string) => void;
}) {
  const { workspace } = useShell();
  const save = useChange(workspace.id, (input: z.infer<typeof saveConnectionInput>) =>
    call(endpoints.saveConnection, { workspaceId: workspace.id, connectionId }, input),
  );
  const form = useForm({
    resolver: zodResolver(
      saveConnectionInput.refine(
        ({ address, key }) => !stored?.hasKey || key !== null || address === stored.address,
        { path: ["key"], error: "Enter the key again, because the address changed." },
      ),
    ),
    defaultValues: {
      name: stored?.name ?? "",
      address: stored?.address ?? "",
      key: null,
      models: stored?.models ?? [newModel],
    },
  });
  const models = useFieldArray({ control: form.control, name: "models" });
  const { errors } = form.formState;
  const title = stored ? "Edit connection" : "Add connection";
  return (
    <>
      <Heading title={title} workspace={workspace.name} />
      <p className="mt-3 text-muted">
        Any endpoint in the OpenAI chat format works. Its models must be able to use tools.
      </p>
      <Panel icon={Send} title="This endpoint receives what Ask reads">
        Every question goes to it, along with the pages Ask reads for the person asking. That
        includes restricted pages.
      </Panel>
      <form
        noValidate
        className="mt-10"
        onSubmit={(event) =>
          void form.handleSubmit((input) => {
            save.mutate(input, {
              onSuccess: (result) => {
                if (result.saved) {
                  onSaved(result.connection.name);
                  return;
                }
                for (const failure of result.failures) {
                  const index = input.models.findIndex(({ name }) => name === failure.model);
                  form.setError(`models.${index}.name`, { message: explainModel(failure) });
                }
              },
            });
          })(event)
        }
      >
        <div className="grid gap-8">
          <Field label="Name" error={errors.name?.message} beside>
            {(control) => <Input {...control} {...form.register("name")} autoComplete="off" />}
          </Field>
          <Field
            label="Address"
            hint="Such as https://api.example.com/v1"
            error={errors.address?.message}
            beside
          >
            {(control) => (
              <Input
                {...control}
                {...form.register("address")}
                type="url"
                inputMode="url"
                autoComplete="off"
              />
            )}
          </Field>
          <Field
            label="Key"
            hint={
              stored?.hasKey
                ? "Leave empty to keep the stored key."
                : "Leave empty if the endpoint needs none."
            }
            error={errors.key?.message}
            beside
          >
            {(control) => (
              <Input
                {...control}
                {...form.register("key", { setValueAs: textOrNull })}
                type="password"
                autoComplete="off"
              />
            )}
          </Field>
        </div>
        <fieldset className="mt-10 border-t border-border pt-8">
          <legend className="sr-only">Models</legend>
          <ul className="grid gap-8">
            {models.fields.map((field, index) => (
              <li key={field.id} className="grid gap-4">
                <Field
                  label={`Model ${index + 1}`}
                  hint="Its name at the endpoint."
                  error={errors.models?.[index]?.name?.message}
                  beside
                >
                  {(control) => (
                    <Input
                      {...control}
                      {...form.register(`models.${index}.name`)}
                      autoComplete="off"
                    />
                  )}
                </Field>
                <Field
                  label={`Context window ${index + 1}`}
                  hint="In tokens. Leave empty to use what the endpoint says."
                  error={errors.models?.[index]?.contextWindow?.message}
                  beside
                >
                  {(control) => (
                    <Input
                      {...control}
                      {...form.register(`models.${index}.contextWindow`, {
                        setValueAs: numberOrNull,
                      })}
                      inputMode="numeric"
                      autoComplete="off"
                    />
                  )}
                </Field>
                {models.fields.length > 1 ? (
                  <div>
                    <Button
                      variant="link"
                      onClick={() => {
                        models.remove(index);
                      }}
                    >
                      Remove model {index + 1}
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          {errors.models?.root ? <ErrorText>{errors.models.root.message}</ErrorText> : null}
          {models.fields.length < MODEL_LIMIT ? (
            <div className="mt-6">
              <Button
                variant="outline"
                onClick={() => {
                  models.append(newModel);
                }}
              >
                Add another model
              </Button>
            </div>
          ) : null}
        </fieldset>
        {save.error ? <ErrorText>{explain(save.error)}</ErrorText> : null}
        {save.data?.saved === false ? (
          <ErrorText>
            Nothing was saved, because a model did not pass its test. The reason is next to it.
          </ErrorText>
        ) : null}
        <div className="mt-10 flex flex-wrap items-center gap-3">
          <Button type="submit" pending={save.isPending}>
            Test and save
          </Button>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <p role="status" className="text-nav text-muted">
            {save.isPending ? "Testing each model. This can take a minute." : null}
          </p>
        </div>
      </form>
    </>
  );
}
