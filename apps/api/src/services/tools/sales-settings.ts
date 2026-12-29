import { randomUUID } from "node:crypto";
import { can, changeSalesSettingsInput, currency } from "@company/shared";
import type { ChangeSalesSettingsInput, Currency, DealStage } from "@company/shared";
import { z } from "zod";
import { roleOf } from "../../domain/access.ts";
import { listOf } from "../../domain/names.ts";
import type { Signer } from "../../repositories/actor-records.ts";
import { problemsIn } from "../agent-pages.ts";
import { isProblem } from "../problem.ts";
import { planSalesSettings } from "../sales-settings.ts";
import { stageCalled, stagesCalled } from "./deals.ts";
import { prepared, writes } from "./tool.ts";
import type { Approvable, Call } from "./tool.ts";

const signerOf = ({ agentId, run }: Call): Signer => ({ id: agentId, runId: run.id });
const refused = (why: string) => `${why} Nothing was changed.`;
const input = z.object({
  change: z.discriminatedUnion("what", [
    z.object({ what: z.literal("currency"), to: currency }),
    z.object({ what: z.literal("addStage"), name: z.string() }),
    z.object({ what: z.literal("renameStage"), stage: z.string(), to: z.string() }),
    z.object({ what: z.literal("orderStages"), stages: z.array(z.string()) }),
    z.object({
      what: z.literal("deleteStage"),
      stage: z.string(),
      dealsTo: z.string().nullable(),
    }),
  ]),
});
type Given = z.output<typeof input>["change"];

/** The same change by IDs, or why a stage is not there. */
function changeOf(
  given: Given,
  stages: Array<DealStage>,
  now: Currency,
): ChangeSalesSettingsInput | string {
  switch (given.what) {
    case "currency":
      return { change: given.what, from: now, to: given.to };
    case "addStage":
      return { change: given.what, id: randomUUID(), name: given.name };
    case "renameStage": {
      const stage = stageCalled(stages, given.stage);
      return typeof stage === "string"
        ? stage
        : { change: given.what, id: stage.id, from: stage.name, to: given.to };
    }
    case "orderStages": {
      const to = stagesCalled(stages, given.stages);
      return typeof to === "string"
        ? to
        : { change: given.what, from: stages.map(({ id }) => id), to: to.map(({ id }) => id) };
    }
    case "deleteStage": {
      const stage = stageCalled(stages, given.stage);
      const to = given.dealsTo === null ? null : stageCalled(stages, given.dealsTo);
      if (typeof stage === "string") {
        return stage;
      }
      return typeof to === "string" ? to : { change: given.what, id: stage.id, to: to?.id ?? null };
    }
  }
}

const REASONS = {
  stage_exists: "Another stage has this name already.",
  stage_in_use: "This stage has deals. Say with dealsTo which stage gets them.",
  invalid:
    "The order needs every stage once, a stage cannot give its deals to itself, and the last stage has to stay.",
};
const isReason = (code: string): code is keyof typeof REASONS => code in REASONS;

const card = (title: string, ...fields: Array<{ name: string; value: string }>) => ({
  title,
  content: { kind: "fields" as const, fields },
});
/** What people see before they decide. */
async function cardOf(
  { records }: Call,
  data: ChangeSalesSettingsInput,
  stages: Array<DealStage>,
): Promise<Pick<Approvable, "title" | "content">> {
  const called = (id: string | null) => stages.find((stage) => stage.id === id)?.name ?? "";
  const inOrder = (ids: Array<string>) => ids.map(called).join(", ");
  switch (data.change) {
    case "currency":
      return card(
        "Change the currency of all deals",
        { name: "Currency", value: `${data.from} → ${data.to}` },
        { name: "Amounts", value: "They stay as they are. Nothing is converted." },
      );
    case "addStage":
      return card(`Add the stage “${data.name}”`, { name: "Place", value: "Last" });
    case "renameStage":
      return card(`Rename the stage “${data.from}”`, {
        name: "Name",
        value: `${data.from} → ${data.to}`,
      });
    case "orderStages":
      return card("Order the stages", { name: "Stages", value: inOrder(data.to) });
    case "deleteStage": {
      const count = await records.stages.dealCount(data.id);
      return card(`Delete the stage “${called(data.id)}”`, {
        name: "Deals",
        value: count === 0 ? "None" : `${count} → ${called(data.to)}`,
      });
    }
  }
}

async function planSettings(
  call: Call,
  { change: given }: z.output<typeof input>,
): Promise<Approvable | string> {
  const { records, run } = call;
  const workspace = await records.workspace();
  const member = await records.member(run.forId);
  if (!workspace || !member || !can(roleOf(workspace, member), "workspace.edit")) {
    return refused("Only the owner and admins can change this, and you work for neither here.");
  }
  const stages = await records.stages.all();
  const change = changeOf(given, stages, currency.parse(workspace.currency));
  if (typeof change === "string") {
    return refused(change);
  }
  const { data, error } = changeSalesSettingsInput.safeParse(change);
  if (error) {
    return refused(problemsIn(error));
  }
  let save: Awaited<ReturnType<typeof planSalesSettings>>;
  try {
    save = await planSalesSettings({ records, workspace }, data);
  } catch (error_) {
    if (isProblem(error_) && isReason(error_.code)) {
      return refused(REASONS[error_.code]);
    }
    throw error_;
  }
  if (!save) {
    return "It is already so. Nothing was changed.";
  }
  const shown = await cardOf(call, data, stages);
  return {
    ...shown,
    plan: { ids: stages.map(({ id }) => id) },
    run: async () => {
      await save(signerOf(call));
      const now = (await records.stages.all()).map(({ name }) => name);
      return {
        output: { text: `${shown.title}: done. The stages are ${listOf(now)}.` },
        isDone: true,
      };
    },
  };
}

/** It starts on Ask, because everyone works with the stages. */
export const salesSettingsTools = {
  change_sales_settings: writes({
    setting: {
      title: "Change the settings of Sales",
      about: "Changes the stages and the currency of deals, for the owner and admins.",
    },
    description:
      "Changes the stages of deals or their currency for the whole workspace. It works only for the owner and admins. find_deals names the stages. addStage puts a new one last. orderStages has the names of all stages, from the first to the last. deleteStage needs dealsTo, the stage that gets its deals, and null when it has none. Won and Lost are no stages, and a stage cannot have these names. Another currency converts no amount. Do it only when someone asks for it.",
    input,
    exclusive: () => true,
    ...prepared(planSettings),
  }),
};
