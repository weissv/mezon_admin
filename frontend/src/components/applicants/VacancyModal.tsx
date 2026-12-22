// src/components/applicants/VacancyModal.tsx
// Вакансия: кого ищем, сколько человек и как проверяем в деле
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Modal } from "../Modal";
import { Button } from "../ui/button";
import { applicantError, applicantsApi } from "../../lib/applicants-api";
import type { ApplicantMeta, TrialFormat, Vacancy, VacancyCategory } from "../../types/applicant";
import { TRIAL_LABELS } from "./applicantMeta";

interface Props {
  vacancy: Vacancy | "new" | null;
  meta: ApplicantMeta | null;
  canHide: boolean;
  currentEmployeeId?: number;
  onClose: () => void;
  onSaved: () => void;
}

/** Обычный формат для должности: дальше его можно поменять */
const defaultTrial = (category: VacancyCategory, title: string): TrialFormat =>
  category === "TEACHING" ? "LESSON" : /админ|секретар|координатор|тьютор|ассистент/i.test(title) ? "DAY" : "NONE";

export function VacancyModal({ vacancy, meta, canHide, currentEmployeeId, onClose, onSaved }: Props) {
  const editing = vacancy && vacancy !== "new" ? vacancy : null;
  const [form, setForm] = useState({ title: "", category: "TEACHING" as VacancyCategory, trialFormat: "LESSON" as TrialFormat, headcount: 1, isPrivate: false, isPublic: false, publicText: "", salaryText: "", scheduleText: "", responsibleId: "", notes: "" });
  const [trialTouched, setTrialTouched] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!vacancy) return;
    setTrialTouched(vacancy !== "new");
    setForm(
      vacancy === "new"
        ? { title: "", category: "TEACHING", trialFormat: "LESSON", headcount: 1, isPrivate: false, isPublic: false, publicText: "", salaryText: "", scheduleText: "", notes: "", responsibleId: meta?.responsibles.some((x) => x.id === currentEmployeeId) ? String(currentEmployeeId) : "" }
        : { ...vacancy, publicText: vacancy.publicText ?? "", salaryText: vacancy.salaryText ?? "", scheduleText: vacancy.scheduleText ?? "", notes: vacancy.notes ?? "", responsibleId: vacancy.responsibleId ? String(vacancy.responsibleId) : "" }
    );
  }, [vacancy, meta, currentEmployeeId]);

  const set = (patch: Partial<typeof form>) =>
    setForm((prev) => {
      const next = { ...prev, ...patch };
      if (!trialTouched && patch.trialFormat === undefined) next.trialFormat = defaultTrial(next.category, next.title);
      return next;
    });

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (form.title.trim().length < 2) return toast.error("Укажите должность");
    if (form.isPublic && !form.isPrivate && !form.publicText.trim()) return toast.error("Добавьте текст для сайта", { description: "Без описания вакансия на сайте выглядит пустой" });
    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        category: form.category,
        trialFormat: form.trialFormat,
        headcount: Math.max(1, Number(form.headcount) || 1),
        responsibleId: form.responsibleId ? Number(form.responsibleId) : null,
        notes: form.notes.trim() || null,
        isPublic: form.isPublic && !form.isPrivate,
        publicText: form.publicText.trim() || null,
        salaryText: form.salaryText.trim() || null,
        scheduleText: form.scheduleText.trim() || null,
        ...(canHide ? { isPrivate: form.isPrivate } : {}),
      };
      if (editing) await applicantsApi.updateVacancy(editing.id, payload);
      else await applicantsApi.createVacancy(payload);
      toast.success(editing ? "Вакансия сохранена" : "Вакансия открыта");
      onSaved();
    } catch (error) {
      toast.error("Не сохранено", { description: applicantError(error) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={vacancy !== null} onClose={onClose} title={editing ? "Вакансия" : "Новая вакансия"} eyebrow="Подбор">
      <form onSubmit={submit} className="space-y-4">
        <label className="block space-y-1.5">
          <span className="mezon-form-label">Должность *</span>
          <input className="mezon-field" value={form.title} maxLength={120} autoFocus placeholder="Например: Учитель истории" onChange={(e) => set({ title: e.target.value })} />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1.5">
            <span className="mezon-form-label">Кого ищем</span>
            <select className="mezon-field" value={form.category} onChange={(e) => set({ category: e.target.value as VacancyCategory })}>
              <option value="TEACHING">Учитель, воспитатель, тренер</option>
              <option value="STAFF">Другой сотрудник</option>
            </select>
          </label>
          <label className="space-y-1.5">
            <span className="mezon-form-label">Проверка в деле</span>
            <select
              className="mezon-field"
              value={form.trialFormat}
              onChange={(e) => {
                setTrialTouched(true);
                set({ trialFormat: e.target.value as TrialFormat });
              }}
            >
              {(Object.keys(TRIAL_LABELS) as TrialFormat[]).map((key) => (
                <option key={key} value={key}>{TRIAL_LABELS[key]}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5">
            <span className="mezon-form-label">Оплата</span>
            <input className="mezon-field" value={form.salaryText} maxLength={120} placeholder="Например: 13–15 млн сум в месяц" onChange={(e) => set({ salaryText: e.target.value })} />
          </label>
          <label className="space-y-1.5">
            <span className="mezon-form-label">График</span>
            <input className="mezon-field" value={form.scheduleText} maxLength={120} placeholder="Например: 5/2, полный день" onChange={(e) => set({ scheduleText: e.target.value })} />
          </label>
          <label className="space-y-1.5">
            <span className="mezon-form-label">Сколько человек нужно</span>
            <input type="number" min={1} max={50} className="mezon-field" value={form.headcount} onChange={(e) => set({ headcount: Number(e.target.value) })} />
          </label>
          <label className="space-y-1.5">
            <span className="mezon-form-label">Ответственный</span>
            <select className="mezon-field" value={form.responsibleId} onChange={(e) => set({ responsibleId: e.target.value })}>
              <option value="">Не назначен</option>
              {meta?.responsibles.map((x) => (
                <option key={x.id} value={x.id}>{x.name}</option>
              ))}
            </select>
          </label>
        </div>
        <p className="text-[12.5px] text-text-tertiary">
          {form.trialFormat === "NONE"
            ? "После собеседования можно сразу принимать решение."
            : `Без состоявшегося этапа «${TRIAL_LABELS[form.trialFormat].toLowerCase()}» решение можно принять, только указав причину.`}
        </p>
        <label className="block space-y-1.5">
          <span className="mezon-form-label">Заметки для себя</span>
          <textarea className="mezon-field min-h-[72px] resize-y" value={form.notes} maxLength={2000} placeholder="На сайт не попадают" onChange={(e) => set({ notes: e.target.value })} />
        </label>
        {!form.isPrivate && (
          <div className="space-y-3">
            <label className="flex items-start gap-2 text-[13px] text-text-secondary">
              <input type="checkbox" className="mt-0.5" checked={form.isPublic} onChange={(e) => set({ isPublic: e.target.checked })} />
              <span>Показывать на mezon.uz в «Работа у нас». Туда попадут должность, оплата, график и текст ниже</span>
            </label>
            {form.isPublic && (
              <label className="block space-y-1.5">
                <span className="mezon-form-label">Текст для сайта</span>
                <textarea className="mezon-field min-h-[180px] resize-y" value={form.publicText} maxLength={3000} placeholder={"Одна-две фразы о работе.\n\nЧем предстоит заниматься\n• …\n• …\n\nЧто важно\n• …"} onChange={(e) => set({ publicText: e.target.value })} />
              </label>
            )}
          </div>
        )}
        {canHide && (
          <label className="flex items-start gap-2 text-[13px] text-text-secondary">
            <input type="checkbox" className="mt-0.5" checked={form.isPrivate} onChange={(e) => set({ isPrivate: e.target.checked })} />
            <span>Закрытая: вакансию и её соискателей видит только директор</span>
          </label>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Отмена</Button>
          <Button type="submit" isLoading={saving}>{editing ? "Сохранить" : "Открыть вакансию"}</Button>
        </div>
      </form>
    </Modal>
  );
}
