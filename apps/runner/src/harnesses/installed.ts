import type { DeviceHarness, HarnessName } from "@company/shared";
import { findProgram } from "../system/host.ts";
import type { Host } from "../system/host.ts";

/** Where the program of a harness is, or what is wrong with it. Its command has the same name. */
export async function installed(
  host: Host,
  harness: HarnessName,
  needs: string,
  env: NodeJS.ProcessEnv = {},
): Promise<string | DeviceHarness> {
  const program = await findProgram(host, harness);
  if (!program) {
    return { state: "missing", harness };
  }
  const version = /\d+\.\d+\.\d+/u.exec((await host.run(program, ["--version"], env)) ?? "")?.[0];
  return !version || version.localeCompare(needs, "en", { numeric: true }) < 0
    ? { state: "outdated", harness, version: version ?? "unknown", needs }
    : program;
}
