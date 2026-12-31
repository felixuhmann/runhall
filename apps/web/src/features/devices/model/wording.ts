import type { Device, HarnessName, DeviceHarness } from "@company/shared";
import { harnessNameOf } from "@/features/chat/model/pauses";
import { noModels, payerText, payers } from "@/features/models/model/wording";

export const platformName: Record<Device["platform"], string> = { macos: "macOS", linux: "Linux" };
/** The computer of the person who reads this. */
export const ownComputer: Record<Device["platform"], string> = {
  macos: "your Mac",
  linux: "your Linux computer",
};

/** How to get its newest version. */
const updates: Record<HarnessName, string> = {
  claude: "Run claude update there.",
  codex: "Run codex update there.",
  scripted: "Update it there.",
};

/** What a coding tool on a device can do now, or what is missing. */
export function harnessText(it: DeviceHarness): string {
  const name = harnessNameOf(it.harness);
  switch (it.state) {
    case "ready":
      if (it.models.length === 0) {
        return `${name} · ${noModels(it.harness)}`;
      }
      return it.harness === "codex"
        ? `${name} · ${payerText(it.harness, it.pays)}`
        : `${name} · ${it.plan ? `${it.plan} plan` : payers[it.pays]}`;
    case "missing":
      return `${name} · not installed`;
    case "outdated":
      return `${name} · version ${it.version} is too old. ${updates[it.harness]} It needs ${it.needs}.`;
    case "signed_out":
      return it.harness === "codex"
        ? `${name} · not signed in. Run this there and sign in with ChatGPT.`
        : `${name} · not signed in. Run claude there and sign in.`;
  }
}
