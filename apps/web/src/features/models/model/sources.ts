import { modelKey } from "@company/shared";
import type { DeviceModel, ModelChoices, PickedModel, ThreadModel } from "@company/shared";
import { harnessNameOf } from "@/features/chat/model/pauses";
import { offerText } from "./wording.ts";

/** An endpoint or a coding tool on a device, and what it offers. */
export interface ModelSource<Picked extends ThreadModel = ThreadModel> {
  id: string;
  name: string;
  /** Who pays, or why nothing can be picked. Null for an endpoint, which always has models. */
  note: string | null;
  models: Array<Picked>;
  /** What people call a model, by its name. An endpoint has no other words. */
  titles: ReadonlyMap<string, string>;
}

export const endpointsOf = ({ endpoints }: ModelChoices): Array<ModelSource<PickedModel>> =>
  endpoints.map(({ id, name, models }) => ({
    id,
    name,
    note: null,
    models: models.map((model) => ({ connectionId: id, model })),
    titles: new Map(),
  }));

/** For a thread that only its person sees. */
export const devicesOf = ({ devices }: ModelChoices): Array<ModelSource<DeviceModel>> =>
  devices.flatMap(({ id: deviceId, name, isOnline, harnesses }) =>
    harnesses.map((it) => ({
      id: sourceIdOf({ deviceId, harness: it.harness }),
      name: `${name} · ${harnessNameOf(it.harness)}`,
      note: isOnline ? offerText(it) : "Offline. Work waits until it is back.",
      models: it.models.map((model) => ({ deviceId, harness: it.harness, model: model.name })),
      titles: new Map(it.models.map((model) => [model.name, model.title])),
    })),
  );

export const sourcesOf = (choices: ModelChoices, isShared: boolean): Array<ModelSource> => [
  ...endpointsOf(choices),
  ...(isShared ? [] : devicesOf(choices)),
];

/** Why the computers of the person are not among the sources. */
export const withoutDevices = (choices: ModelChoices, isShared: boolean): string | undefined =>
  isShared && choices.devices.length > 0
    ? "The models of your own computer are only in Only me threads."
    : undefined;

/** Without what the workspace would begin to pay for: every device, and `current`. */
export const withoutNewCosts = (
  sources: Array<ModelSource>,
  current: ThreadModel,
): Array<ModelSource> =>
  sources.flatMap((source) => {
    const models = source.models.filter(
      (model) => "deviceId" in model || modelKey(model) === modelKey(current),
    );
    // One that has none by itself stays, because its note says why.
    return models.length > 0 || source.models.length === 0 ? [{ ...source, models }] : [];
  });

/** What someone searches for, in the names of the sources and in what people call their models. */
export function matching<Picked extends ThreadModel>(
  sources: Array<ModelSource<Picked>>,
  query: string,
): Array<ModelSource<Picked>> {
  const words = query.trim().toLowerCase();
  return sources.flatMap((source) => {
    const models = source.name.toLowerCase().includes(words)
      ? source.models
      : source.models.filter((model) =>
          `${model.model} ${titleIn(source, model)}`.toLowerCase().includes(words),
        );
    // One without models stays, because its note says why.
    return models.length > 0 || (!words && source.models.length === 0)
      ? [{ ...source, models }]
      : [];
  });
}

/** What a new agent starts with: the owner's default, or the only one there is. */
export function startingModel(choices: ModelChoices | undefined): PickedModel | null {
  const offered = choices ? endpointsOf(choices).flatMap(({ models }) => models) : [];
  return choices?.default ?? (offered.length === 1 ? offered[0] : undefined) ?? null;
}

export const sourceIdOf = ({ deviceId, harness }: Omit<DeviceModel, "model">) =>
  `${deviceId}/${harness}`;
export const has = ({ models }: ModelSource, value: ThreadModel) =>
  models.some((model) => modelKey(model) === modelKey(value));

/** Null for one that its device does not offer now. */
export const offeredNow = (
  sources: Array<ModelSource> | undefined,
  value: ThreadModel | null,
): ThreadModel | null =>
  value && "deviceId" in value && sources && !sources.some((source) => has(source, value))
    ? null
    : value;

/** The same for the model of a thread. Without a list nobody knows, so the thread keeps it. */
export const stillOffered = (
  sources: Array<ModelSource> | undefined,
  value: ThreadModel | null,
): ThreadModel | null =>
  value &&
  "deviceId" in value &&
  sources?.some(({ id, models }) => id === sourceIdOf(value) && models.length === 0)
    ? value
    : offeredNow(sources, value);

/** The model, with its source when there are several, because two can offer the same one. */
export function nameOfSource(sources: Array<ModelSource>, value: ThreadModel) {
  const source = sources.find((each) => has(each, value));
  const title = titleIn(source, value);
  return source && sources.length > 1 ? `${title} · ${source.name}` : title;
}

export const titleIn = (source: ModelSource | undefined, { model }: ThreadModel) =>
  source?.titles.get(model) ?? model;

/** Whether this is Codex on a device where it is signed in. A device does not offer it otherwise. */
export const usesChatGpt = (
  sources: Array<ModelSource> | undefined,
  value: ThreadModel | null,
): boolean =>
  value !== null &&
  "deviceId" in value &&
  value.harness === "codex" &&
  sources?.some(({ id }) => id === sourceIdOf(value)) === true;
