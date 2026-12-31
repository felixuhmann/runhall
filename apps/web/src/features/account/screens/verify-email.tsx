import type { Me } from "@company/shared";
import { useQuery } from "@tanstack/react-query";
import { LogIn } from "lucide-react";
import { useSearchParams } from "react-router";
import { LinkButton } from "@/components/common/buttons";
import { Loaded } from "@/components/common/feedback";
import { verifyQuery } from "@/features/account/api/queries";
import { NeedInvitation } from "@/features/account/components/need-invitation";
import { useAccountSearch } from "@/features/account/hooks/use-account-search";
import { accountPath } from "@/features/account/model/next";
import { AccountCard, StillSignedIn } from "@/features/account/parts/account-frame";
import { reasonOf } from "@/lib/api/refusal";

const deadLink = new Set(["TOKEN_EXPIRED", "INVALID_TOKEN", "USER_NOT_FOUND"]);

export function VerifyEmail({ me }: { me: Me | null }) {
  const [search] = useSearchParams();
  const { next } = useAccountSearch();
  const signIn = accountPath("/sign-in", next);
  const query = useQuery(verifyQuery(search.get("token") ?? ""));
  const reason = reasonOf(query.error) ?? "";
  if (reason === "invite_only") {
    return <NeedInvitation next={next} />;
  }
  if (deadLink.has(reason)) {
    return (
      <AccountCard
        title="This link does not work"
        description="It may have expired. Sign in to get a new one."
      >
        <LinkButton icon={LogIn} to={signIn}>
          Sign in
        </LinkButton>
      </AccountCard>
    );
  }
  return (
    <Loaded query={query}>
      {() =>
        me ? (
          <StillSignedIn title="Email confirmed" me={me} next={signIn} />
        ) : (
          <AccountCard title="Email confirmed" description="Sign in with the password you chose.">
            <LinkButton icon={LogIn} to={signIn}>
              Sign in
            </LinkButton>
          </AccountCard>
        )
      }
    </Loaded>
  );
}
