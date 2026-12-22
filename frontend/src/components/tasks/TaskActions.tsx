// Кнопки строки и карточки: что можно, решает сервер (task.can)
import { useState } from "react";
import { toast } from "sonner";
import { Send } from "lucide-react";
import { Button } from "../ui/button";
import { taskError, tasksApi } from "../../lib/tasks-api";
import type { Task } from "../../types/task";
import type { AskKind } from "./TaskAskModal";

export function TaskActions({ task, onAsk, onChanged }: { task: Task; onAsk: (kind: AskKind) => void; onChanged: () => void }) {
  const [saving, setSaving] = useState(false);
  const run = async (action: () => Promise<unknown>, done: string) => {
    setSaving(true);
    try {
      await action();
      toast.success(done);
    } catch (error) {
      toast.error(taskError(error));
    } finally {
      setSaving(false);
      onChanged();
    }
  };
  const { can } = task;
  return (
    <>
      {can.approve && <Button size="sm" disabled={saving} onClick={() => run(() => tasksApi.approve(task.id), "Принято, закрыто")}>Принять</Button>}
      {can.return && <Button size="sm" variant="outline" disabled={saving} onClick={() => onAsk("return")}>Вернуть</Button>}
      {can.take && <Button size="sm" disabled={saving} onClick={() => run(() => tasksApi.take(task.id), "Взято в работу")}>Беру</Button>}
      {can.submit && !can.take && <Button size="sm" disabled={saving} onClick={() => onAsk("submit")}>Сдать</Button>}
      {can.move && <Button size="sm" variant="outline" disabled={saving} onClick={() => onAsk("move")}>Перенести</Button>}
      {can.remind && (
        <Button size="sm" variant="ghost" className="!px-2" disabled={saving} title="Напомнить в Telegram" aria-label={`Напомнить в Telegram: ${task.title}`} onClick={() => run(() => tasksApi.remind(task.id), "Бот напомнил исполнителю")}><Send /></Button>
      )}
    </>
  );
}
