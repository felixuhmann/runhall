import type { DeviceHarness, FromDevice, HarnessName } from "@company/shared";
import type { Harness } from "../harnesses/harness.ts";
import type { Masker } from "../masking/masker.ts";

/** How often Runhall hears what this computer offers, because a person can install or sign in. */
const REPORT_MS = 10 * 60_000;

/** What a coding tool offers, as Runhall may see it. */
export async function offerOf(harness: Harness, { here }: Masker): Promise<DeviceHarness> {
  const offer = await harness.report();
  return offer.state === "ready"
    ? { ...offer, models: offer.models.map((it) => ({ ...it, title: here(it.title) })) }
    : offer;
}

/** Tells Runhall what the coding tools here offer. `lineNow` is the connection, if there is one. */
export function openReports(
  harnesses: Array<Harness>,
  {
    masker,
    say,
    lineNow,
  }: {
    masker: Masker;
    say: (line: string) => void;
    lineNow: () => ((message: FromDevice) => void) | null;
  },
) {
  let next: NodeJS.Timeout | undefined;
  let newest = 0;
  let reported: Array<DeviceHarness> = [];

  /** One that cannot say what it offers must not keep the others from it. */
  const offersOf = (harness: Harness) =>
    offerOf(harness, masker).then(
      (offer) => [offer],
      (error: unknown) => {
        const why = error instanceof Error ? error.message : "";
        say(`Runhall could not look at ${harness.name}. ${why}`);
        return [];
      },
    );

  async function report() {
    const to = lineNow();
    newest += 1;
    const number = newest;
    clearTimeout(next);
    const offers = (await Promise.all(harnesses.map(offersOf))).flat();
    // One that began later knows better, also on another connection.
    if (to && lineNow() === to && number === newest) {
      to({ type: "report", harnesses: offers });
      reported = offers;
      clearTimeout(next);
      next = setTimeout(() => void report(), REPORT_MS).unref();
    }
  }

  return {
    report,
    /** Whether Runhall thinks that this one does not work. */
    isOut: (name: HarnessName) =>
      reported.some(({ harness, state }) => harness === name && state !== "ready"),
    end: () => {
      clearTimeout(next);
    },
  };
}
