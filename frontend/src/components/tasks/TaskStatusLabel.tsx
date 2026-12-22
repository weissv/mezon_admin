import clsx from "clsx";
import type { Task } from "../../types/task";
import { STATUS_META } from "./taskMeta";

export function TaskStatusLabel({ task }: { task: Pick<Task, "status" | "isLate"> }) {
  const { label, tone } = STATUS_META[task.status];
  return <span className={clsx("apj-status", task.isLate ? "apj-status--bad" : tone && `apj-status--${tone}`)}>{task.isLate ? "Просрочено" : label}</span>;
}
