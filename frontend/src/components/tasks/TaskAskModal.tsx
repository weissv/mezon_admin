// Переходы, для которых нужно слово: сдать, перенести, вернуть, снять
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Modal } from "../Modal";
import { Button } from "../ui/button";
import { taskError, tasksApi } from "../../lib/tasks-api";
import type { Task } from "../../types/task";
import { shiftDay, todayKey } from "./taskMeta";

export type AskKind = "move" | "submit" | "return" | "cancel";
export interface TaskAsk {
  task: Task;
  kind: AskKind;
}

const TEXT: Record<AskKind, { title: string; label: string; done: string }> = {
  move: { title: "Перенести срок", label: "Почему не получается и что нужно?", done: "Срок перенесён" },
  submit: { title: "Сдать результат", label: "Что сделано? Ссылка или пара слов", done: "Сдано" },
  return: { title: "Вернуть исполнителю", label: "Чего не хватает?", done: "Возвращено исполнителю" },
  cancel: { title: "Снять поручение", label: "Почему больше не нужно?", done: "Поручение снято" },
};

export function TaskAskModal({ ask, onClose, onDone }: { ask: TaskAsk | null; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [day, setDay] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!ask) return;
    setText("");
    // По умолчанию — день после текущего срока, но не раньше завтра
    const today = todayKey();
    setDay(shiftDay(ask.task.dueOn > today ? ask.task.dueOn : today, 1));
  }, [ask]);

  const save = async () => {
    if (!ask) return;
    const { task, kind } = ask;
    setSaving(true);
    try {
      if (kind === "move") await tasksApi.move(task.id, day, text.trim());
      if (kind === "submit") await tasksApi.submit(task.id, text.trim());
      if (kind === "return") await tasksApi.giveBack(task.id, text.trim());
      if (kind === "cancel") await tasksApi.cancel(task.id, text.trim());
      toast.success(TEXT[kind].done);
      onClose();
    } catch (error) {
      toast.error(taskError(error));
    } finally {
      setSaving(false);
      onDone();
    }
  };

  return (
    <Modal
      isOpen={ask !== null}
      onClose={onClose}
      title={ask ? TEXT[ask.kind].title : ""}
      eyebrow={ask ? `П-${ask.task.id}` : ""}
      description={ask?.task.title}
      size="sm"
      footer={<Button isLoading={saving} disabled={!text.trim() || (ask?.kind === "move" && !day)} onClick={save}>Сохранить</Button>}
    >
      {ask && (
        <div className="space-y-4">
          <label className="block space-y-1.5">
            <span className="mezon-form-label">{TEXT[ask.kind].label}</span>
            <textarea className="mezon-field !h-auto" rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          {ask.kind === "move" && (
            <label className="block space-y-1.5">
              <span className="mezon-form-label">Новый срок</span>
              <input type="date" className="mezon-field" min={todayKey()} value={day} onChange={(e) => setDay(e.target.value)} />
            </label>
          )}
        </div>
      )}
    </Modal>
  );
}
