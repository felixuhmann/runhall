import { useState } from "react";
import type { ReactNode } from "react";
import type { PickerProps } from "@/features/issues/parts/pickers";

/** Shows the choice while it is on its way, and what someone else chose when they were faster. */
export function PropertyRow<Value, Input>({
  label,
  value,
  change,
  edit: { send, isPending, refusal, forget },
  children,
}: {
  label: string;
  value: Value;
  change: (from: Value, to: Value) => Input;
  edit: {
    send: (input: Input) => void;
    isPending: boolean;
    refusal: string | null;
    forget: () => void;
  };
  children: (props: PickerProps<Value>) => ReactNode;
}) {
  const [chosen, setChosen] = useState(value);
  return (
    <div className="grid gap-1">
      <div className="flex min-w-0 items-center gap-2">
        <span className="w-21 shrink-0 text-sm wrap-anywhere text-muted-foreground">{label}</span>
        {children({
          value: isPending ? chosen : value,
          onChange: (to, from) => {
            setChosen(to);
            send(change(from, to));
          },
          onOpen: forget,
          isPlain: true,
        })}
      </div>
      {refusal ? (
        <p role="alert" className="text-sm wrap-anywhere text-destructive">
          {refusal}
        </p>
      ) : null}
    </div>
  );
}

/** What stands among the properties, and is not picked from a menu. */
export const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex min-w-0 items-start gap-2 text-sm">
    <span className="w-21 shrink-0 leading-7 text-muted-foreground">{label}</span>
    {children}
  </div>
);
