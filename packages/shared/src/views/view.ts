import { z } from "zod";
import { savedDealView } from "../deals/filter.ts";
import { savedIssueView } from "../issues/filter.ts";

/** The settings are those of its kind, which never changes. */
export const savedView = z.discriminatedUnion("kind", [savedIssueView, savedDealView]);
export type SavedView = z.infer<typeof savedView>;
export type ViewKind = SavedView["kind"];
type KeptOf<View> = View extends SavedView ? Pick<View, "kind" | "settings"> : never;
/** What a view keeps of a list. */
export type KeptView = KeptOf<SavedView>;
/** The client picks the ID, so that repeating the request makes no second view. */
export const createViewInput = z.discriminatedUnion("kind", [
  savedIssueView.omit({ revision: true }),
  savedDealView.omit({ revision: true }),
]);
export type CreateViewInput = z.infer<typeof createViewInput>;
export const renameViewInput = savedIssueView.pick({ name: true });
/** With the revision that the person saw. A new name does not count as one. */
const changed = { kind: true, settings: true, revision: true } as const;
export const updateViewInput = z.discriminatedUnion("kind", [
  savedIssueView.pick(changed),
  savedDealView.pick(changed),
]);
export type UpdateViewInput = z.infer<typeof updateViewInput>;
