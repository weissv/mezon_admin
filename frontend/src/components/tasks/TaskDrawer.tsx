// Карточка поручения: условия, связь с заявкой, история и комментарии
import { useCallback, useEffect, useState } from "react";
import clsx from "clsx";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ArrowUpRight, Lock, Repeat, X } from "lucide-react";
import { Button } from "../ui/button";
import { Spinner } from "../ui/LoadingState";
import { taskError, tasksApi } from "../../lib/tasks-api";
import type { TaskDetail, TaskPatch, TaskPerson } from "../../types/task";
import { TaskActions } from "./TaskActions";
import type { AskKind } from "./TaskAskModal";
import { EVENT_LABELS, formatDay } from "./taskMeta";
import { TaskStatusLabel } from "./TaskStatusLabel";

interface Props {
  taskId: number | null;
  people: TaskPerson[];
  refreshKey: number;
  /** Поверх карточки открыто окно: Esc закрывает его, а не карточку */
  covered: boolean;
  onAsk: (task: TaskDetail, kind: AskKind) => void;
  onChanged: () => void;
  onClose: () => void;
}
const stamp = (value: string) => new Date(value).toLocaleString("ru-RU", { timeZone: "Asia/Tashkent", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function TaskDrawer({ taskId, people, refreshKey, covered, onAsk, onChanged, onClose }: Props) {
  const [task, setTask] = useState<TaskDetail | null>(null);
  const [comment, setComment] = useState("");
  const [requestId, setRequestId] = useState("");
  const [saving, setSaving] = useState(false);

  const show = useCallback((data: TaskDetail) => {
    setTask(data);
    setRequestId(data.maintenanceRequest ? String(data.maintenanceRequest.id) : "");
  }, []);

  useEffect(() => {
    if (taskId === null) return setTask(null);
    let active = true;
    tasksApi.get(taskId).then(
      (data) => active && show(data),
      (error) => {
        if (!active) return;
        toast.error(taskError(error));
        onClose();
      }
    );
    return () => {
      active = false;
    };
  }, [taskId, refreshKey, show, onClose]);
  useEffect(() => setComment(""), [taskId]);

  useEffect(() => {
    if (taskId === null || covered) return;
    const close = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [taskId, covered, onClose]);

  if (taskId === null) return null;

  const run = async (action: () => Promise<TaskDetail>) => {
    setSaving(true);
    try {
      show(await action());
      onChanged();
      return true;
    } catch (error) {
      toast.error(taskError(error));
      return false;
    } finally {
      setSaving(false);
    }
  };
  const save = (patch: TaskPatch) => run(() => tasksApi.update(taskId, patch));
  const linked = task?.maintenanceRequest ? String(task.maintenanceRequest.id) : "";

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={task?.title ?? "Поручение"}>
      <div className="fixed inset-0 bg-[rgba(24,20,30,0.42)]" onClick={onClose} />
      <div className="mezon-drawer translate-x-0">
        {!task || task.id !== taskId ? (
          <div className="flex flex-1 items-center justify-center"><Spinner size="lg" /></div>
        ) : (
          <>
            <div className="mezon-drawer__hero pb-4">
              <button type="button" autoFocus onClick={onClose} className="mezon-icon-btn mezon-drawer__close" aria-label="Закрыть"><X className="h-[18px] w-[18px]" /></button>
              <p className="flex items-center gap-3 text-[12.5px] text-text-secondary">
                П-{task.id}
                {task.isPrivate && <span className="inline-flex items-center gap-1"><Lock className="h-3 w-3" /> закрытое</span>}
                {task.isRegular && <span className="inline-flex items-center gap-1"><Repeat className="h-3 w-3" /> по расписанию</span>}
              </p>
              <h2 className="tsk-name pr-10">{task.title}</h2>
              <div className="mt-3 flex flex-wrap items-center gap-2"><TaskStatusLabel task={task} /><TaskActions task={task} onAsk={(kind) => onAsk(task, kind)} onChanged={onChanged} /></div>
            </div>
            <div className="mezon-scrollbar flex-1 space-y-6 overflow-y-auto px-6 py-5 text-[13.5px]">
              <dl className="grid grid-cols-[130px_minmax(0,1fr)] items-baseline gap-y-2.5">
                <dt className="text-text-secondary">Готово, когда</dt>
                <dd className="whitespace-pre-wrap">{task.result || "не указано"}</dd>
                <dt className="text-text-secondary">Ответственный</dt>
                <dd>
                  {task.can.edit ? (
                    <select className="mezon-field !w-auto max-w-full" aria-label="Ответственный" disabled={saving} value={task.owner?.id ?? ""} onChange={(e) => save({ ownerId: Number(e.target.value) })}>
                      {!people.some((p) => p.id === task.owner?.id) && <option value={task.owner?.id ?? ""} disabled>{task.owner?.name ?? "Не выбран"}</option>}
                      {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  ) : task.owner?.name ?? "не выбран"}
                </dd>
                <dt className="text-text-secondary">Поставил</dt>
                <dd>{task.author?.name ?? "—"}</dd>
                <dt className="text-text-secondary">Срок</dt>
                <dd>{formatDay(task.dueOn)}{task.moves > 0 && `, сначала был ${formatDay(task.firstDueOn)}`}</dd>
                <dt className="text-text-secondary">Заявка</dt>
                <dd className="flex flex-wrap items-center gap-2">
                  {task.maintenanceRequest && <Link className="inline-flex items-center gap-1 font-medium text-accent hover:underline" to="/maintenance">№ {task.maintenanceRequest.id}: {task.maintenanceRequest.title} <ArrowUpRight className="h-3.5 w-3.5" /></Link>}
                  {task.can.edit ? (
                    <>
                      <input className="mezon-field !w-[110px]" inputMode="numeric" placeholder="Номер" aria-label="Номер связанной заявки" value={requestId} onChange={(e) => setRequestId(e.target.value.replace(/\D/g, "").slice(0, 9))} />
                      {requestId !== linked && <Button size="sm" variant="outline" disabled={saving} onClick={() => save({ maintenanceRequestId: requestId ? Number(requestId) : null })}>{requestId ? "Связать" : "Убрать"}</Button>}
                    </>
                  ) : !task.maintenanceRequest && "нет"}
                </dd>
              </dl>
              {task.can.edit && (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                  <label className="inline-flex items-center gap-1.5"><input type="checkbox" disabled={saving} checked={task.isImportant} onChange={(e) => save({ isImportant: e.target.checked })} /> Автор принимает лично</label>
                  <label className="inline-flex items-center gap-1.5" title="Видят только автор, ответственный и директор"><input type="checkbox" disabled={saving} checked={task.isPrivate} onChange={(e) => save({ isPrivate: e.target.checked })} /> Закрытое</label>
                  {task.can.cancel && <Button size="sm" variant="ghost" className="ml-auto" onClick={() => onAsk(task, "cancel")}>Снять поручение</Button>}
                </div>
              )}
              <section className="space-y-3">
                <h3 className="text-[14px] font-semibold">История</h3>
                <ol className="space-y-2.5">
                  {task.events.map((e) => (
                    <li key={e.id} className="grid grid-cols-[104px_minmax(0,1fr)] gap-x-2">
                      <time className="text-[12.5px] text-text-secondary">{stamp(e.createdAt)}</time>
                      <div className={clsx("min-w-0", e.type === "COMMENT" && "rounded-lg bg-bg-inset px-3 py-2")}>
                        <span className="font-medium">{EVENT_LABELS[e.type]}</span>
                        {e.author && <span className="text-text-secondary"> · {e.author}{e.via === "TELEGRAM" && ", из Telegram"}</span>}
                        {e.text && <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{e.text}</p>}
                      </div>
                    </li>
                  ))}
                </ol>
                <form
                  className="flex items-end gap-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (comment.trim() && (await run(() => tasksApi.comment(taskId, comment.trim())))) setComment("");
                  }}
                >
                  <textarea className="mezon-field !h-auto flex-1" rows={2} maxLength={2000} placeholder="Комментарий увидит вторая сторона" aria-label="Комментарий" value={comment} onChange={(e) => setComment(e.target.value)} />
                  <Button type="submit" variant="outline" disabled={saving || !comment.trim()}>Отправить</Button>
                </form>
              </section>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
