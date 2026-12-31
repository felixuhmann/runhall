import type { Deal } from "@company/shared";
import { Ban, Undo2 } from "lucide-react";
import { QuietButton } from "@/components/common/buttons";
import { Fact } from "@/components/common/property-row";
import { TextLink } from "@/components/common/text-link";
import { useRenewal } from "@/features/deals/hooks/use-closing";
import { dealPath } from "@/features/deals/model/address";
import { useShell } from "@/hooks/use-shell";
import { RenewalLink, StartRenewal } from "./renewal.tsx";

/** The deal before this one, and the one that carries it on. */
export function DealRenewals({ deal }: { deal: Deal }) {
  const { workspace } = useShell();
  const { renews } = deal;
  return (
    <>
      {renews ? (
        <Fact label="Renews">
          <TextLink
            to={dealPath(workspace.id, renews.id)}
            title={renews.name}
            className="min-w-0 truncate px-2.5 leading-7"
          >
            {renews.name}
          </TextLink>
        </Fact>
      ) : null}
      <NextRenewal deal={deal} />
    </>
  );
}

/** The deal that carries this one on, or whether one will. */
function NextRenewal({ deal }: { deal: Deal }) {
  const renewing = useRenewal();
  const { state, endsOn, renewal, willRenew } = deal;
  if (renewal) {
    return (
      <Fact label="Renewal">
        <span className="min-w-0 px-2.5">
          <RenewalLink renewal={renewal} />
        </span>
      </Fact>
    );
  }
  return state === "won" && endsOn !== null ? (
    <Fact label="Renewal">
      <span className="grid min-w-0 justify-items-start gap-1 px-2.5">
        {willRenew ? (
          <>
            <StartRenewal deal={deal} renewal={renewing} />
            <QuietButton icon={Ban} onClick={() => void renewing.setWillRenew(deal, false)}>
              Will not be renewed
            </QuietButton>
          </>
        ) : (
          <>
            <span className="leading-7">Will not be renewed</span>
            <QuietButton icon={Undo2} onClick={() => void renewing.setWillRenew(deal, true)}>
              Expect it again
            </QuietButton>
          </>
        )}
      </span>
    </Fact>
  ) : null;
}
