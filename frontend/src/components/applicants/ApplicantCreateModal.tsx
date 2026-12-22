// src/components/applicants/ApplicantCreateModal.tsx
// Новый соискатель и, если уже договорились, сразу встреча. По номеру показываем прошлые обращения.
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle } from "lucide-react";
import { Modal } from "../Modal";
import { Button } from "../ui/button";
import { applicantError, applicantsApi, notifyApplicantsChanged } from "../../lib/applicants-api";
import type { ApplicantMeta, RelatedApplicant, Vacancy } from "../../types/applicant";
import { MeetingForm, emptyMeeting, meetingPayload, type MeetingDraft } from "./MeetingForm";
import { RelatedList } from "./RelatedList";

interface Props {
  isOpen: boolean;
  /** Время, выбранное в календаре (datetime-local) */
  startsAt?: string;
  meta: ApplicantMeta | null;
  vacancies: Vacancy[];
  currentEmployeeId?: number;
  defaultVacancyId?: number;
  onClose: () => void;
  onCreated: (id: number) => void;
  onOpen: (id: number) => void;
}

const empty = { fullName: "", phone: "+998 ", vacancyId: "", source: "Telegram", responsibleId: "", comment: "" };

export function ApplicantCreateModal({ isOpen, startsAt, meta, vacancies, currentEmployeeId, defaultVacancyId, onClose, onCreated, onOpen }: Props) {
  const [form, setForm] = useState(empty);
  const [withMeeting, setWithMeeting] = useState(false);
  const [meeting, setMeeting] = useState<MeetingDraft>(emptyMeeting());
  const [related, setRelated] = useState<RelatedApplicant[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setForm({
      ...empty,
      vacancyId: defaultVacancyId ? String(defaultVacancyId) : "",
      responsibleId: meta?.responsibles.some((x) => x.id === currentEmployeeId) ? String(currentEmployeeId) : "",
    });
    setWithMeeting(Boolean(startsAt));
    setMeeting(emptyMeeting("INTERVIEW", startsAt ?? "", currentEmployeeId ? [currentEmployeeId] : []));
    setRelated([]);
  }, [isOpen, startsAt, defaultVacancyId, currentEmployeeId, meta]);

  const digits = form.phone.replace(/\D/g, "");
  useEffect(() => {
    if (!isOpen || digits.length < 9 || (digits.startsWith("998") && digits.length < 12)) return setRelated([]);
    let cancelled = false;
    const id = setTimeout(() => {
      applicantsApi.lookup(digits).then((data) => !cancelled && setRelated(data)).catch(() => undefined);
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [digits, isOpen]);

  const set = (key: keyof typeof empty) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const vacancy = vacancies.find((v) => String(v.id) === form.vacancyId) ?? null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (form.fullName.trim().length < 2) return toast.error("Укажите имя");
    if (withMeeting && !meeting.startsAt) return toast.error("Укажите время встречи");
    setSaving(true);
    try {
      const applicant = await applicantsApi.create({
        fullName: form.fullName.trim(),
        phone: form.phone,
        vacancyId: form.vacancyId ? Number(form.vacancyId) : null,
        source: form.source,
        responsibleId: form.responsibleId ? Number(form.responsibleId) : null,
        comment: form.comment.trim() || null,
      });
      if (withMeeting) {
        // Карточка уже создана: если встреча не сохранилась, человек не теряется
        await applicantsApi.createMeeting(applicant.id, meetingPayload(meeting)).catch((error) =>
          toast.error("Соискатель создан, но встреча не назначена", { description: applicantError(error) })
        );
      }
      toast.success("Соискатель добавлен");
      notifyApplicantsChanged();
      onCreated(applicant.id);
    } catch (error) {
      toast.error("Не удалось добавить", { description: applicantError(error) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Новый соискатель" eyebrow="Подбор" size="lg">
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1.5">
            <span className="mezon-form-label">Имя и фамилия *</span>
            <input className="mezon-field" value={form.fullName} onChange={set("fullName")} maxLength={150} autoFocus />
          </label>
          <label className="space-y-1.5">
            <span className="mezon-form-label">Телефон</span>
            <input className="mezon-field" type="tel" value={form.phone} onChange={set("phone")} maxLength={32} />
          </label>
          <label className="space-y-1.5">
            <span className="mezon-form-label">Вакансия</span>
            <select className="mezon-field" value={form.vacancyId} onChange={set("vacancyId")}>
              <option value="">Не указана</option>
              {vacancies.filter((v) => v.status === "OPEN" || String(v.id) === form.vacancyId).map((v) => (
                <option key={v.id} value={v.id}>{v.title}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5">
            <span className="mezon-form-label">Откуда узнали</span>
            <select className="mezon-field" value={form.source} onChange={set("source")}>
              {(meta?.sources ?? [form.source]).map((source) => (
                <option key={source} value={source}>{source}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5">
            <span className="mezon-form-label">Ответственный</span>
            <select className="mezon-field" value={form.responsibleId} onChange={set("responsibleId")}>
              <option value="">Не назначен</option>
              {meta?.responsibles.map((x) => (
                <option key={x.id} value={x.id}>{x.name}</option>
              ))}
            </select>
          </label>
        </div>
        {related.length > 0 && (
          <div className="mezon-card space-y-2">
            <p className="flex items-center gap-2 text-[13px] font-semibold text-primary">
              <AlertTriangle className="h-4 w-4 text-[var(--text-warning)]" /> Этот номер уже есть в базе
            </p>
            <RelatedList items={related} onOpen={(id) => { onClose(); onOpen(id); }} />
          </div>
        )}
        <label className="flex items-center gap-2 text-[13.5px] font-medium text-primary">
          <input type="checkbox" checked={withMeeting} onChange={(e) => setWithMeeting(e.target.checked)} /> Сразу назначить встречу
        </label>
        {withMeeting && <MeetingForm draft={meeting} onChange={setMeeting} meta={meta} vacancy={vacancy} />}
        <label className="block space-y-1.5">
          <span className="mezon-form-label">Комментарий</span>
          <textarea className="mezon-field min-h-[64px] resize-y" value={form.comment} onChange={set("comment")} maxLength={2000} placeholder="Опыт, пожелания, о чём договорились" />
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Отмена</Button>
          <Button type="submit" isLoading={saving}>Добавить</Button>
        </div>
      </form>
    </Modal>
  );
}
