// Новое поручение или целый список, вставленный из чата
import { useEffect, useState } from "react";
import clsx from "clsx";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { Modal } from "../Modal";
import { Button } from "../ui/button";
import { taskError, tasksApi } from "../../lib/tasks-api";
import type { TaskPerson } from "../../types/task";
import { parseTaskList, type DueKey } from "./parseTaskList";
import { dueFromHeading, todayKey } from "./taskMeta";

interface Draft {
  key: number;
  title: string;
  result: string;
  ownerId: number | null;
  dueOn: string;
  isImportant: boolean;
  isPrivate: boolean;
  heading: DueKey | null;
  hint: string;
}
let nextKey = 1;
const blank = (): Draft => ({ key: nextKey++, title: "", result: "", ownerId: null, dueOn: "", isImportant: false, isPrivate: false, heading: null, hint: "Кто отвечает?" });
const ready = (d: Draft) => d.title.trim().length >= 3 && d.ownerId !== null && d.dueOn !== "";

const EXAMPLE = `СЕГОДНЯ
1. Что сделать. Контроль: по чему видно, что готово? @ответственный

ДО КОНЦА НЕДЕЛИ
2. …`;

export type CreateMode = "single" | "list";

export function TaskCreateModal({ mode, people, onClose, onCreated }: { mode: CreateMode | null; people: TaskPerson[]; onClose: () => void; onCreated: () => void }) {
  const [text, setText] = useState("");
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (mode === "single") setDrafts([blank()]);
    if (mode === "list") setDrafts(null);
  }, [mode]);

  const parse = () => {
    const items = parseTaskList(text, people);
    if (!items.length) return toast.error("Не нашли пунктов. Нужны номера или маркеры в начале строк");
    if (items.length > 60) return toast.error("За один раз — не больше 60 поручений");
    const nameOf = (id: number) => people.find((p) => p.id === id)?.name ?? "";
    setDrafts(
      items.map((item) => ({
        ...blank(),
        title: item.title.slice(0, 500),
        result: item.result.slice(0, 1000),
        ownerId: !item.everyone && item.owners.length === 1 ? item.owners[0] : null,
        dueOn: dueFromHeading(item.due),
        heading: item.due,
        hint: item.everyone ? "Указаны все. Кто собирает?" : item.owners.length > 1 ? `Кто главный: ${item.owners.map(nameOf).join(" или ")}?` : "Кто отвечает?",
      }))
    );
  };

  const patch = (key: number, change: Partial<Draft>) => setDrafts((all) => all?.map((d) => (d.key === key ? { ...d, ...change } : d)) ?? null);
  /** Конец четверти выбирают один раз: дата подставится всем пунктам этого заголовка */
  const setDue = (draft: Draft, dueOn: string) =>
    setDrafts((all) => all?.map((d) => (d.key === draft.key || (draft.heading === "quarter" && d.heading === "quarter" && !d.dueOn) ? { ...d, dueOn } : d)) ?? null);

  const create = async () => {
    if (!drafts?.every(ready)) return;
    setSaving(true);
    try {
      const { ids } = await tasksApi.create(
        drafts.map((d) => ({ title: d.title.trim(), result: d.result.trim() || null, ownerId: d.ownerId!, dueOn: d.dueOn, isImportant: d.isImportant, isPrivate: d.isPrivate }))
      );
      const silent = [...new Set(drafts.map((d) => people.find((p) => p.id === d.ownerId)).filter((p) => p && !p.hasTelegram).map((p) => p!.name))];
      toast.success(ids.length === 1 ? `Поручение П-${ids[0]} поставлено` : `Поставлено поручений: ${ids.length}`, {
        description: silent.length ? `Без Telegram, увидят только в ERP: ${silent.join(", ")}` : undefined,
      });
      setText("");
      onCreated();
      onClose();
    } catch (error) {
      toast.error(taskError(error));
    } finally {
      setSaving(false);
    }
  };

  const missing = drafts?.filter((d) => !ready(d)).length ?? 0;
  const step = mode === "list" && !drafts;
  return (
    <Modal
      isOpen={mode !== null}
      onClose={onClose}
      title={step ? "Вставить список" : mode === "list" ? "Проверьте поручения" : "Новое поручение"}
      eyebrow="Поручения"
      size="lg"
      closeOnBackdrop={false}
      footer={
        step ? (
          <Button disabled={!text.trim()} onClick={parse}>Разобрать</Button>
        ) : (
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            {missing > 0 && <span className="mr-auto text-[13px] text-[var(--text-warning)]">{drafts!.length > 1 ? `Заполните ответственного и срок. Осталось: ${missing}` : "Нужны поручение, ответственный и срок"}</span>}
            {mode === "list" && <Button variant="ghost" onClick={() => setDrafts(null)}>Назад к тексту</Button>}
            <Button isLoading={saving} disabled={missing > 0 || !drafts?.length} onClick={create}>{drafts && drafts.length > 1 ? `Поставить: ${drafts.length}` : "Поставить"}</Button>
          </div>
        )
      }
    >
      {step ? (
        <label className="block space-y-1.5">
          <span className="mezon-form-label">Вставьте список так, как пишете его в чат</span>
          <textarea className="mezon-field !h-auto" rows={15} placeholder={EXAMPLE} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
      ) : (
        <div className="space-y-3">
          <div className="overflow-hidden rounded-xl border border-border-card">
            {drafts?.map((d) => (
              <div key={d.key} className={clsx("tsk-draft", mode === "list" && !ready(d) && "tsk-draft--open")}>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1 space-y-2">
                    <textarea className="mezon-field !h-auto !min-h-0 font-semibold" rows={d.title.length > 80 ? 2 : 1} maxLength={500} placeholder="Что сделать" aria-label="Что сделать" value={d.title} onChange={(e) => patch(d.key, { title: e.target.value })} />
                    <input className="mezon-field" maxLength={1000} placeholder="Готово, когда…" aria-label={`Готово, когда: ${d.title}`} value={d.result} onChange={(e) => patch(d.key, { result: e.target.value })} />
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <select className="mezon-field !w-auto min-w-0 max-w-full" aria-label={`Ответственный: ${d.title}`} value={d.ownerId ?? ""} onChange={(e) => patch(d.key, { ownerId: e.target.value ? Number(e.target.value) : null })}>
                        <option value="">{d.hint}</option>
                        {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                      <input type="date" className="mezon-field !w-auto" min={todayKey()} aria-label={`Срок: ${d.title}`} value={d.dueOn} onChange={(e) => setDue(d, e.target.value)} />
                      <label className="inline-flex items-center gap-1.5 text-[13px]"><input type="checkbox" checked={d.isImportant} onChange={(e) => patch(d.key, { isImportant: e.target.checked })} /> Приму лично</label>
                      <label className="inline-flex items-center gap-1.5 text-[13px]" title="Видят только вы, ответственный и директор"><input type="checkbox" checked={d.isPrivate} onChange={(e) => patch(d.key, { isPrivate: e.target.checked })} /> Закрытое</label>
                    </div>
                  </div>
                  {drafts.length > 1 && <button type="button" className="mezon-icon-btn" aria-label={`Убрать из списка: ${d.title}`} title="Убрать из списка" onClick={() => setDrafts(drafts.filter((x) => x.key !== d.key))}><Trash2 className="h-4 w-4" /></button>}
                </div>
              </div>
            ))}
          </div>
          <Button size="sm" variant="ghost" onClick={() => setDrafts([...(drafts ?? []), blank()])}><Plus /> Ещё одно</Button>
        </div>
      )}
    </Modal>
  );
}
