import { use } from "react";
import { TaskRow } from "@/features/chat/components/messages/task-row";
import type { Work } from "@/features/chat/model/messages";
import { TaskContext } from "@/features/chat/parts/thread-context";

export function TaskGroup({ work }: { work: Array<Work> }) {
  const thread = use(TaskContext);
  if (!thread) {
    return null;
  }
  const steps = new Set(work.flatMap((it) => ("position" in it ? [it.position] : [])));
  const tasks = thread.conversation.tasks.filter(({ step }) => steps.has(step));
  if (!tasks.length) {
    return null;
  }
  const count = tasks.length;
  const active = tasks.some((task) => task.open);
  return (
    <section className="flex flex-col gap-1">
      <h3 className="text-sm font-medium">
        {active ? "Working" : "Worked"} on {count === 1 ? "1 task" : `${count} tasks`}
      </h3>
      <ul className="divide-y rounded-xl border">
        {tasks.map((task) => (
          <TaskRow
            key={task.id + task.state + JSON.stringify(task.reason)}
            task={task}
            caller={thread.conversation}
            open={thread.open}
          />
        ))}
      </ul>
    </section>
  );
}
