import type { Task } from "@company/shared";
import type { ReactNode } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

/** The thread of a task, above the one that handed it over. Stays away while there is no task. */
export const TaskSheet = ({
  task,
  onClose,
  children,
}: {
  task: (Task & { from: string }) | undefined;
  onClose: () => void;
  children: ReactNode;
}) => (
  <Sheet
    open={!!task}
    onOpenChange={(open) => {
      if (!open) {
        onClose();
      }
    }}
  >
    {task?.conversationId ? (
      <SheetContent className="bg-background data-[side=right]:w-full data-[side=right]:sm:max-w-xl md:has-[aside]:data-[side=right]:max-w-6xl">
        <SheetHeader className="border-b pr-12 wrap-anywhere">
          <SheetTitle>
            {task.agent.name} · {task.title}
          </SheetTitle>
          <SheetDescription>Task from {task.from}</SheetDescription>
        </SheetHeader>
        {children}
      </SheetContent>
    ) : null}
  </Sheet>
);
