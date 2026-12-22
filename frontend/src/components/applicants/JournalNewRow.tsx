// src/components/applicants/JournalNewRow.tsx
// Новая строка журнала: заполняется слева направо, Enter сохраняет и открывает следующую
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { applicantError, applicantsApi } from "../../lib/applicants-api";
import type { RelatedApplicant, Vacancy } from "../../types/applicant";
import { STAGE_META } from "./applicantMeta";
import { parseTime, toIso } from "./journalMeta";
import { ConfirmCell, Grow, SelectCell } from "./JournalCells";

interface Props {
  day: string;
  vacancies: Vacancy[];
  defaultVacancyId?: number;
  onSaved: (day: string) => void;
  onClose: () => void;
  onOpen: (applicantId: number) => void;
  onNewVacancy: () => void;
}

const empty = { time: "", name: "", phone: "", comment: "", confirmed: false };

export function JournalNewRow({ day: initialDay, vacancies, defaultVacancyId, onSaved, onClose, onOpen, onNewVacancy }: Props) {
  const [day, setDay] = useState(initialDay);
  const [form, setForm] = useState(empty);
  const [vacancyId, setVacancyId] = useState(defaultVacancyId ? String(defaultVacancyId) : "");
  const [related, setRelated] = useState<RelatedApplicant[]>([]);
  const [saving, setSaving] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    first.current?.focus({ preventScroll: true });
    root.current?.scrollIntoView({ block: "nearest" });
  }, []);

  const digits = form.phone.replace(/\D/g, "");
  const fullPhone = digits.length === 9 || (digits.startsWith("998") && digits.length === 12);
  useEffect(() => {
    if (!fullPhone) return setRelated([]);
    let stale = false;
    applicantsApi.lookup(digits).then((found) => !stale && setRelated(found)).catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [digits, fullPhone]);

  const set = (patch: Partial<typeof empty>) => setForm((current) => ({ ...current, ...patch }));
  const asNote = form.name.trim() !== "" && !vacancyId && !digits;

  const save = async (existing?: RelatedApplicant) => {
    if (saving) return;
    const time = parseTime(form.time);
    const name = form.name.trim();
    if (!day) return void toast.error("Укажите дату");
    if (!time) {
      first.current?.focus();
      return void toast.error("Укажите время", { description: "Например, 920 или 9:20" });
    }
    if (!name && !existing) return void toast.error("Напишите, кто придёт или что за дело");
    const startsAt = toIso(day, time);
    const comment = form.comment.trim() || null;
    setSaving(true);
    try {
      const meeting = { kind: "INTERVIEW" as const, startsAt, durationMin: 40, confirmed: form.confirmed, interviewerIds: [], summary: comment };
      if (existing) await applicantsApi.createMeeting(existing.id, meeting);
      else if (asNote) await applicantsApi.createNote({ title: name, startsAt, confirmed: form.confirmed, comment });
      else await applicantsApi.create({ fullName: name, phone: form.phone.trim() || null, vacancyId: vacancyId ? Number(vacancyId) : null, meeting });
      setForm(empty);
      setRelated([]);
      onSaved(day);
      first.current?.focus({ preventScroll: true });
    } catch (error) {
      toast.error("Строка не сохранена", { description: applicantError(error) });
    } finally {
      setSaving(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (event.key === "Escape") onClose();
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
      event.preventDefault();
      void save();
    }
  };

  const vacancy = vacancies.find((v) => String(v.id) === vacancyId);

  return (
    <div className="apj-new" ref={root} onKeyDown={onKeyDown} role="group" aria-label="Новая строка">
      <div className="apj-row">
        <div className="apj-c-time"><input ref={first} className="apj-input apj-input--box tabular-nums" aria-label="Время" placeholder="9:20" inputMode="numeric" value={form.time} onChange={(e) => set({ time: e.target.value })} onBlur={() => set({ time: parseTime(form.time) ?? form.time })} /></div>
        <div className="apj-c-name"><input className="apj-input apj-input--box" aria-label="Кандидат" placeholder="Кандидат или своё дело" maxLength={150} value={form.name} onChange={(e) => set({ name: e.target.value })} /></div>
        <div className="apj-c-phone"><input className="apj-input apj-input--box tabular-nums" aria-label="Телефон" placeholder="Телефон" inputMode="tel" value={form.phone} onChange={(e) => set({ phone: e.target.value })} /></div>
        <div className="apj-c-vacancy">
          <SelectCell col="new-vacancy" className="apj-select--box" label="Должность" value={vacancyId} onChange={(value) => (value === "new" ? onNewVacancy() : setVacancyId(value))} display={vacancy ? vacancy.title : <span className="text-text-tertiary">Должность</span>}>
            <option value="">Не указана</option>
            {vacancies.filter((v) => v.status === "OPEN").map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
            <option value="new">Новая вакансия…</option>
          </SelectCell>
        </div>
        <div className="apj-c-confirm"><ConfirmCell checked={form.confirmed} label="Подтвердил, что придёт" onChange={(confirmed) => set({ confirmed })} /></div>
        <div className="apj-c-comment">
          <Grow value={form.comment}><textarea className="apj-input apj-input--box" rows={1} aria-label="Комментарий" placeholder="Комментарий" maxLength={2000} value={form.comment} onChange={(e) => set({ comment: e.target.value })} /></Grow>
        </div>
      </div>
      <div className="apj-new__foot">
        <label className="flex items-center gap-2">Дата <input type="date" className="mezon-field !h-8 !w-auto" value={day} onChange={(e) => setDay(e.target.value)} /></label>
        <span className="apj-new__hint">
          {asNote ? "Без телефона и должности запишется как своё дело: время займёт, в соискатели не попадёт." : "Tab — следующая ячейка, Enter — сохранить и начать новую строку."}
        </span>
        <span className="ml-auto flex gap-2">
          <Button size="sm" variant="ghost" onClick={onClose}>Закрыть</Button>
          <Button size="sm" isLoading={saving} onClick={() => save()}>Сохранить</Button>
        </span>
      </div>
      {related.length > 0 && (
        <ul className="apj-related" role="status">
          {related.map((person) => (
            <li key={person.id}>
              <span className={person.doNotInvite ? "text-[var(--text-danger)]" : undefined}>
                Этот номер уже есть: <button type="button" className="font-medium underline" onClick={() => onOpen(person.id)}>{person.fullName}</button>
                {" · "}{[person.vacancy?.title, STAGE_META[person.stage].label.toLowerCase(), person.closeReason, person.doNotInvite && `не приглашать: ${person.doNotInviteReason}`].filter(Boolean).join(" · ")}
              </span>
              {!person.doNotInvite && <Button size="sm" variant="outline" onClick={() => save(person)}>Назначить этому человеку</Button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
