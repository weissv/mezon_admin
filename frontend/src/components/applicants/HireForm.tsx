// src/components/applicants/HireForm.tsx
// Приём на работу: заводит сотрудника и черновик приказа, данные берёт из карточки
import { useState } from "react";
import { toast } from "sonner";
import { ApiRequestError } from "../../lib/api";
import { Button } from "../ui/button";
import { applicantError, applicantsApi } from "../../lib/applicants-api";
import type { ApplicantDetail, HirePayload, HireResult } from "../../types/applicant";
import { TRIAL_LABELS } from "./applicantMeta";
import { dayKey } from "./journalMeta";
import { splitName } from "./lessonMeta";

interface Props {
  applicant: ApplicantDetail;
  onCancel: () => void;
  onHired: (result: HireResult) => void;
  /** Отметить «Принят», не заводя сотрудника */
  onMarkOnly?: () => void;
}

const RATES = ["1", "0.75", "0.5", "0.25"];

export function HireForm({ applicant, onCancel, onHired, onMarkOnly }: Props) {
  const [form, setForm] = useState(() => ({ ...splitName(applicant.fullName), position: applicant.vacancy?.title ?? "", rate: "1", hireDate: dayKey(new Date()), createOrder: true, trialSkipReason: "" }));
  const [namesake, setNamesake] = useState<{ id: number; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<typeof form>) => {
    setForm((current) => ({ ...current, ...patch }));
    setNamesake(null);
  };

  const submit = async (extra: Pick<HirePayload, "existingEmployeeId" | "allowNamesake"> = {}) => {
    const rate = Number(form.rate.replace(",", "."));
    if (!form.lastName.trim() || !form.firstName.trim()) return toast.error("Укажите фамилию и имя");
    if (!form.position.trim()) return toast.error("Укажите должность");
    if (!(rate > 0)) return toast.error("Укажите ставку, например 1 или 0,5");
    if (!form.hireDate) return toast.error("Укажите дату выхода");
    if (applicant.trialPending && !form.trialSkipReason.trim()) return toast.error("Укажите, почему принимаете без пробного этапа");
    setSaving(true);
    try {
      const { trialSkipReason, ...fields } = form;
      onHired(await applicantsApi.hire(applicant.id, { ...fields, middleName: form.middleName.trim() || null, rate, ...(applicant.trialPending ? { trialSkipReason: trialSkipReason.trim() } : {}), ...extra }));
    } catch (error) {
      const existing = error instanceof ApiRequestError ? (error.details as { employeeId?: number } | undefined)?.employeeId : undefined;
      if (existing) setNamesake({ id: existing, message: applicantError(error) });
      else toast.error("Не удалось оформить", { description: applicantError(error) });
    } finally {
      setSaving(false);
    }
  };

  const field = (key: "lastName" | "firstName" | "middleName" | "position", label: string, wide = false) => (
    <label className={wide ? "space-y-1.5 sm:col-span-2" : "space-y-1.5"}>
      <span className="mezon-form-label">{label}</span>
      <input className="mezon-field" value={form[key]} maxLength={150} onChange={(e) => set({ [key]: e.target.value })} />
    </label>
  );

  return (
    <form
      className="mezon-card space-y-4"
      aria-label="Приём на работу"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <p className="text-[14px] font-semibold text-primary">Принять на работу</p>
      <div className="grid gap-4 sm:grid-cols-2">
        {field("lastName", "Фамилия *")}
        {field("firstName", "Имя *")}
        {field("middleName", "Отчество")}
        <label className="space-y-1.5">
          <span className="mezon-form-label">Выходит на работу *</span>
          <input type="date" className="mezon-field" value={form.hireDate} onChange={(e) => set({ hireDate: e.target.value })} />
        </label>
        {field("position", "Должность *")}
        <label className="space-y-1.5">
          <span className="mezon-form-label">Ставка *</span>
          <input className="mezon-field" inputMode="decimal" list="hire-rates" value={form.rate} onChange={(e) => set({ rate: e.target.value })} />
          <datalist id="hire-rates">{RATES.map((rate) => <option key={rate} value={rate} />)}</datalist>
        </label>
        {applicant.trialPending && (
          <label className="space-y-1.5 sm:col-span-2">
            <span className="mezon-form-label">{TRIAL_LABELS[applicant.vacancy!.trialFormat]} не проведён. Почему принимаете без него? *</span>
            <input className="mezon-field" maxLength={300} value={form.trialSkipReason} onChange={(e) => set({ trialSkipReason: e.target.value })} />
          </label>
        )}
      </div>
      <label className="flex items-center gap-2 text-[13px] text-text-secondary">
        <input type="checkbox" checked={form.createOrder} onChange={(e) => set({ createOrder: e.target.checked })} />
        Сразу подготовить черновик приказа о приёме
      </label>
      {namesake ? (
        <div className="space-y-3 rounded-lg bg-tint-orange px-3 py-3 text-[13px] text-[var(--text-warning)]" role="alert">
          <p>{namesake.message}. Это тот же человек?</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" type="button" isLoading={saving} onClick={() => submit({ existingEmployeeId: namesake.id })}>Да, связать с ним</Button>
            <Button size="sm" type="button" variant="outline" disabled={saving} onClick={() => submit({ allowNamesake: true })}>Нет, завести нового</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {onMarkOnly && <Button size="sm" type="button" variant="ghost" className="mr-auto" disabled={saving || applicant.trialPending} onClick={onMarkOnly}>Только отметить «Принят»</Button>}
          <Button size="sm" type="button" variant="ghost" onClick={onCancel}>Отмена</Button>
          <Button size="sm" type="submit" isLoading={saving}>Принять</Button>
        </div>
      )}
    </form>
  );
}
