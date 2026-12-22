// Регулярные поручения: список, история исполнения, правка расписания
import { useCallback, useEffect, useState } from "react";
import clsx from "clsx";
import { toast } from "sonner";
import { Pencil } from "lucide-react";
import { Modal } from "../Modal";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/EmptyState";
import { LoadingCard } from "../ui/LoadingState";
import { taskError, tasksApi } from "../../lib/tasks-api";
import type { TaskPerson, TaskTemplate, TaskTemplatePayload } from "../../types/task";
import { MARK_LABELS, WEEKDAYS, formatDay, rhythmText } from "./taskMeta";

type Form = Omit<TaskTemplatePayload, "ownerId"> & { ownerId: number | null };
const EMPTY: Form = { title: "", result: "", ownerId: null, rhythm: "WEEKLY", weekday: 1, monthDay: 1, leadDays: 0, isImportant: false, isPrivate: false, isActive: true };

export function TemplateList({ people, creating, onCloseCreate, onChanged }: { people: TaskPerson[]; creating: boolean; onCloseCreate: () => void; onChanged: () => void }) {
  const [items, setItems] = useState<TaskTemplate[] | null>(null);
  const [editing, setEditing] = useState<TaskTemplate | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => tasksApi.templates().then(setItems, (error) => { setItems([]); toast.error(taskError(error)); }), []);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    if (creating) setForm(EMPTY);
  }, [creating]);

  const edit = (item: TaskTemplate) => {
    setForm({ ...item, result: item.result ?? "", ownerId: people.some((p) => p.id === item.owner?.id) ? item.owner!.id : null, weekday: item.weekday ?? 1, monthDay: item.monthDay ?? 1 });
    setEditing(item);
  };
  const close = () => {
    setEditing(null);
    onCloseCreate();
  };
  const set = (patch: Partial<Form>) => setForm((current) => ({ ...current, ...patch }));
  const save = async () => {
    if (!form.ownerId) return;
    setSaving(true);
    try {
      const { title, result, ownerId, rhythm, weekday, monthDay, leadDays, isImportant, isPrivate, isActive } = form;
      await tasksApi.saveTemplate(editing?.id ?? null, { title: title.trim(), result: result?.trim() || null, ownerId, rhythm, weekday, monthDay, leadDays, isImportant, isPrivate, isActive });
      toast.success("Расписание сохранено");
      close();
      await load();
      onChanged();
    } catch (error) {
      toast.error(taskError(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      {!items ? (
        <LoadingCard message="Загружаем расписание…" height={220} />
      ) : !items.length ? (
        <EmptyState title="Регулярных поручений пока нет" description="Добавьте то, что повторяется: отчёты, оплаты, вечерний обход. Поручение будет появляться в журнале само." className="py-10" />
      ) : (
        <>
          <p className="text-[13px] text-text-secondary">Квадраты показывают последние шесть раз: зелёный — сдано в срок, жёлтый — позже, красный — не сдано.</p>
          <div className="overflow-x-auto rounded-xl border border-border-card bg-surface-primary">
            <table className="w-full min-w-[760px] text-left text-[13.5px]">
              <thead className="text-[12px] text-text-secondary"><tr>{["Что", "Когда", "Ответственный", "Следующий срок", "Как было", ""].map((h, i) => <th key={i} className="px-4 py-2.5 font-semibold">{h}</th>)}</tr></thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id} className={clsx("border-t border-separator", !item.isActive && "text-text-tertiary")}>
                    <td className="px-4 py-3"><b className="font-semibold">{item.title}</b>{!item.isActive && <Badge variant="neutral" className="ml-2">Остановлено</Badge>}{item.result && <p className="text-[12.5px] text-text-secondary">Готово, когда: {item.result}</p>}</td>
                    <td className="px-4 py-3">{rhythmText(item)}</td>
                    <td className="px-4 py-3">{item.owner?.name ?? "Не выбран"}</td>
                    <td className="px-4 py-3">{item.nextOn ? formatDay(item.nextOn) : "—"}</td>
                    <td className="px-4 py-3">
                      {item.history.length ? <span className="flex gap-1" role="img" aria-label={item.history.map((m) => MARK_LABELS[m]).join(", ")}>{item.history.map((m, i) => <i key={i} title={MARK_LABELS[m]} className={clsx("tsk-mark", m !== "ok" && `tsk-mark--${m}`)} />)}</span> : <span className="text-text-tertiary">пока нет</span>}
                    </td>
                    <td className="px-4 py-3 text-right">{item.canEdit && <button type="button" className="mezon-icon-btn" aria-label={`Изменить: ${item.title}`} title="Изменить" onClick={() => edit(item)}><Pencil className="h-4 w-4" /></button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <Modal isOpen={creating || editing !== null} onClose={close} title={editing ? "Изменить расписание" : "Регулярное поручение"} eyebrow="Поручения" size="md" closeOnBackdrop={false} footer={<Button isLoading={saving} disabled={form.title.trim().length < 3 || !form.ownerId} onClick={save}>Сохранить</Button>}>
        <div className="space-y-4">
          <label className="block space-y-1.5"><span className="mezon-form-label">Что сделать</span><input className="mezon-field" maxLength={500} value={form.title} onChange={(e) => set({ title: e.target.value })} /></label>
          <label className="block space-y-1.5"><span className="mezon-form-label">Готово, когда</span><input className="mezon-field" maxLength={1000} value={form.result ?? ""} onChange={(e) => set({ result: e.target.value })} /></label>
          <label className="block space-y-1.5"><span className="mezon-form-label">Ответственный</span>
            <select className="mezon-field" value={form.ownerId ?? ""} onChange={(e) => set({ ownerId: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Выберите человека</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5"><span className="mezon-form-label">Как часто</span>
              <select className="mezon-field" value={form.rhythm} onChange={(e) => set({ rhythm: e.target.value as Form["rhythm"], ...(e.target.value === "DAILY" ? { leadDays: 0 } : {}) })}>
                <option value="DAILY">Каждый день</option><option value="WEEKLY">Каждую неделю</option><option value="MONTHLY">Каждый месяц</option>
              </select>
            </label>
            {form.rhythm === "WEEKLY" && <label className="block space-y-1.5"><span className="mezon-form-label">День недели</span><select className="mezon-field" value={form.weekday ?? 1} onChange={(e) => set({ weekday: Number(e.target.value) })}>{WEEKDAYS.map((name, i) => <option key={name} value={i + 1}>{name}</option>)}</select></label>}
            {form.rhythm === "MONTHLY" && <label className="block space-y-1.5"><span className="mezon-form-label">Число месяца</span><input type="number" min={1} max={31} className="mezon-field" value={form.monthDay ?? ""} onChange={(e) => set({ monthDay: Number(e.target.value) || null })} /></label>}
            {form.rhythm !== "DAILY" && <label className="block space-y-1.5"><span className="mezon-form-label">Поставить заранее, дней</span><input type="number" min={0} max={20} className="mezon-field" value={form.leadDays} onChange={(e) => set({ leadDays: Math.min(20, Math.max(0, Number(e.target.value) || 0)) })} /></label>}
          </div>
          {form.rhythm === "MONTHLY" && (form.monthDay ?? 0) > 28 && <p className="text-[12.5px] text-text-secondary">В коротком месяце срок будет в последний день.</p>}
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-[13.5px]">
            <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={form.isImportant} onChange={(e) => set({ isImportant: e.target.checked })} /> Автор принимает лично</label>
            <label className="inline-flex items-center gap-1.5" title="Видят только автор, ответственный и директор"><input type="checkbox" checked={form.isPrivate} onChange={(e) => set({ isPrivate: e.target.checked })} /> Закрытое</label>
            {editing && <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={form.isActive} onChange={(e) => set({ isActive: e.target.checked })} /> Действует</label>}
          </div>
        </div>
      </Modal>
    </div>
  );
}
