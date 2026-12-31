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
  const renewing = useRenewal();
  const { state, endsOn, renews, renewal, willRenew } = deal;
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
      {renewal ? (
        <Fact label="Renewal">
          <span className="min-w-0 px-2.5">
            <RenewalLink renewal={renewal} />
          </span>
        </Fact>
      ) : state === "won" && endsOn !== null ? (
        <Fact label="Renewal">
          {willRenew ? (
            <span className="grid min-w-0 justify-items-start gap-1 px-2.5">
              <StartRenewal deal={deal} renewal={renewing} />
              <QuietButton icon={Ban} onClick={() => void renewing.setWillRenew(deal, false)}>
                Will not be renewed
              </QuietButton>
            </span>
          ) : (
            <span className="grid min-w-0 justify-items-start gap-1 px-2.5">
              <span className="leading-7">Will not be renewed</span>
              <QuietButton icon={Undo2} onClick={() => void renewing.setWillRenew(deal, true)}>
                Expect it again
              </QuietButton>
            </span>
          )}
        </Fact>
      ) : null}
    </>
  );
}
