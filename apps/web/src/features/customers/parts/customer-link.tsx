import { Link } from "react-router";
import { customerPath } from "@/features/customers/model/customers";
import { useShell } from "@/hooks/use-shell";

export function CustomerLink({
  name,
  ...to
}: Parameters<typeof customerPath>[1] & { name: string }) {
  const { workspace } = useShell();
  return (
    <Link
      to={customerPath(workspace.id, to)}
      title={name}
      className="block max-w-40 truncate rounded-md outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      {name}
    </Link>
  );
}
