import { useQuery } from "@tanstack/react-query";
import { UserCheck } from "lucide-react";
import { useState } from "react";
import { Checklist, ChecklistItem } from "@/components/common/checklist";
import { ErrorText } from "@/components/common/feedback";
import { CommandGroup } from "@/components/ui/command";
import { Skeleton } from "@/components/ui/skeleton";
import { PersonAvatar } from "@/features/people/parts/names";
import { threadPeopleQuery } from "@/features/threads/api/queries";
import { explainOrganize } from "@/features/threads/model/wording";
import { FormButtons } from "@/features/threads/parts/forms/form";
import type { FormProps } from "@/features/threads/parts/forms/form";
import { explain } from "@/lib/api/explain";

export function AssignForm({
  workspaceId,
  userId: me,
  thread: { id, owners },
  isPending,
  error,
  save,
}: FormProps) {
  const people = useQuery(threadPeopleQuery(workspaceId, id));
  const isOwned = (userId: string) => owners.some((owner) => owner.userId === userId);
  const isOwner = isOwned(me);
  const loading = people.error ? (
    <ErrorText>{explain(people.error)}</ErrorText>
  ) : (
    <Skeleton className="h-24" />
  );
  const [chosen, setChosen] = useState<string>();
  return (
    <form
      className="grid min-w-0 gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (chosen !== undefined) {
          save({ action: "assign", userId: chosen });
        }
      }}
    >
      <p className="text-muted-foreground">
        {isOwner
          ? "Whoever you choose takes your place as an owner. You can still write in the thread."
          : "Whoever you choose becomes an owner too."}
      </p>
      {people.data ? (
        <Checklist label="People" placeholder="Find people…">
          <CommandGroup>
            {people.data
              .filter(({ userId }) => userId !== me || !isOwner)
              .map(({ userId, name }) => (
                <ChecklistItem
                  key={userId}
                  value={userId}
                  keywords={[name]}
                  isChecked={chosen === userId}
                  disabled={isPending}
                  onSelect={setChosen}
                >
                  <PersonAvatar name={name} />
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  {isOwned(userId) ? (
                    <span className="text-xs text-muted-foreground">Owner</span>
                  ) : null}
                </ChecklistItem>
              ))}
          </CommandGroup>
        </Checklist>
      ) : (
        loading
      )}
      {error ? <ErrorText>{explainOrganize(error)}</ErrorText> : null}
      <FormButtons
        icon={UserCheck}
        label="Assign"
        isPending={isPending}
        isReady={chosen !== undefined}
      />
    </form>
  );
}
