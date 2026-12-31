import { TextLink } from "@/components/common/text-link";
import { customerPath } from "@/features/customers/model/address";
import { useShell } from "@/hooks/use-shell";

export function CustomerLink({
  name,
  ...to
}: Parameters<typeof customerPath>[1] & { name: string }) {
  const { workspace } = useShell();
  return (
    <TextLink to={customerPath(workspace.id, to)} title={name} className="block max-w-40 truncate">
      {name}
    </TextLink>
  );
}
