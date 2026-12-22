// src/components/applicants/MeetingForm.tsx
// Поля встречи: вид, время, где, кто проводит. Занятость собеседующих видна сразу.
import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { AlertTriangle, X } from "lucide-react";
import { applicantsApi } from "../../lib/applicants-api";
import type { ApplicantMeta, BusyInterviewer, Meeting, MeetingKind, MeetingPayload, VacancyBrief } from "../../types/applicant";
import { toLocalInputValue } from "../leads/leadMeta";
import { DEFAULT_DURATION, KIND_LABELS } from "./applicantMeta";
import { LessonPicker } from "./LessonPicker";
import { lessonDuration, lessonTopic } from "./lessonMeta";

export interface MeetingDraft {
  kind: MeetingKind;
  startsAt: string; // значение datetime-local
  durationMin: number;
  place: string;
  topic: string;
  confirmed: boolean;
  interviewerIds: number[];
}

export const emptyMeeting = (kind: MeetingKind = "INTERVIEW", startsAt = "", interviewerIds: number[] = []): MeetingDraft => ({
  kind,
  startsAt,
  durationMin: DEFAULT_DURATION[kind],
  place: "",
  topic: "",
  confirmed: false,
  interviewerIds,
});

export const draftFromMeeting = (meeting: Meeting): MeetingDraft => ({
  kind: meeting.kind,
  startsAt: toLocalInputValue(meeting.startsAt),
  durationMin: meeting.durationMin,
  place: meeting.place ?? "",
  topic: meeting.topic ?? "",
  confirmed: meeting.confirmed,
  interviewerIds: meeting.interviewers.map((x) => x.id),
});

export const meetingPayload = (draft: MeetingDraft): MeetingPayload => ({
  ...draft,
  startsAt: new Date(draft.startsAt).toISOString(),
  place: draft.place.trim() || null,
  topic: draft.topic.trim() || null,
});

const DURATIONS = [
  [20, "20 минут"], [30, "30 минут"], [40, "40 минут"], [60, "1 час"], [90, "1,5 часа"],
  [120, "2 часа"], [240, "Полдня"], [480, "Весь день"],
] as const;

const TOPIC: Record<MeetingKind, { label: string; placeholder: string }> = {
  INTERVIEW: { label: "О чём поговорить", placeholder: "Необязательно" },
  TRIAL_LESSON: { label: "Класс, предмет и тема", placeholder: "Например: 7-А, русский язык, причастие" },
  TRIAL_DAY: { label: "Что поручим", placeholder: "Например: встреча родителей, работа с журналом" },
};

interface MeetingFormProps {
  draft: MeetingDraft;
  onChange: (draft: MeetingDraft) => void;
  meta: ApplicantMeta | null;
  vacancy?: VacancyBrief | null;
  excludeMeetingId?: number;
}

export function MeetingForm({ draft, onChange, meta, vacancy, excludeMeetingId }: MeetingFormProps) {
  const [busy, setBusy] = useState<BusyInterviewer[]>([]);
  const set = (patch: Partial<MeetingDraft>) => onChange({ ...draft, ...patch });
  const interviewers = useMemo(() => new Map(meta?.interviewers.map((x) => [x.id, x.name]) ?? []), [meta]);
  const selected = draft.interviewerIds.join(",");

  useEffect(() => {
    if (!draft.startsAt || !selected) return setBusy([]);
    let cancelled = false;
    const id = setTimeout(() => {
      applicantsApi
        .availability(new Date(draft.startsAt).toISOString(), draft.durationMin, selected.split(",").map(Number), excludeMeetingId)
        .then((data) => !cancelled && setBusy(data))
        .catch(() => !cancelled && setBusy([]));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [draft.startsAt, draft.durationMin, selected, excludeMeetingId]);

  // Пробный урок предлагаем для вакансий, где он предусмотрен; остальным — пробный день
  const kinds: MeetingKind[] = ["INTERVIEW"];
  if (vacancy?.trialFormat === "LESSON" || draft.kind === "TRIAL_LESSON" || !vacancy) kinds.push("TRIAL_LESSON");
  if (vacancy?.trialFormat !== "LESSON" || draft.kind === "TRIAL_DAY") kinds.push("TRIAL_DAY");
  // Пробный идёт на уроке самого учителя: это не накладка
  const ownLesson = draft.kind === "TRIAL_LESSON" ? `урок ${draft.startsAt.slice(11, 16)}` : null;
  const conflicts = busy
    .map((item) => ({ ...item, messages: item.messages.filter((text) => !ownLesson || !text.startsWith(ownLesson)) }))
    .filter((item) => item.messages.length);
  const past = draft.startsAt && new Date(draft.startsAt).getTime() < Date.now();

  return (
    <div className="space-y-4">
      <div className="mezon-filter-chips apl-chips" role="radiogroup" aria-label="Вид встречи">
        {kinds.map((kind) => (
          <button
            key={kind}
            type="button"
            role="radio"
            aria-checked={draft.kind === kind}
            className={clsx("mezon-filter-chip", draft.kind === kind && "mezon-filter-chip--active")}
            onClick={() => set({ kind, durationMin: DEFAULT_DURATION[kind] })}
          >
            {KIND_LABELS[kind]}
          </button>
        ))}
      </div>
      {draft.kind === "TRIAL_LESSON" && (
        <label className="block space-y-1.5">
          <span className="mezon-form-label">Урок из расписания</span>
          <LessonPicker
            vacancyTitle={vacancy?.title}
            day={draft.startsAt.slice(0, 10)}
            onPick={({ day, lesson }) =>
              set({ startsAt: `${day}T${lesson.startTime}`, durationMin: lessonDuration(lesson), topic: lessonTopic(lesson), place: lesson.room ?? "", interviewerIds: lesson.teacher ? [lesson.teacher.id] : draft.interviewerIds })
            }
          />
          <span className="block text-[12px] text-text-tertiary">Подставятся время, класс, кабинет и учитель. Каникулы в расписании не учтены</span>
        </label>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="space-y-1.5">
          <span className="mezon-form-label">Когда *</span>
          <input type="datetime-local" className="mezon-field" value={draft.startsAt} onChange={(e) => set({ startsAt: e.target.value })} />
          {past ? <span className="block text-[12px] text-text-tertiary">Время уже прошло: после сохранения внесите итог</span> : null}
        </label>
        <label className="space-y-1.5">
          <span className="mezon-form-label">Сколько длится</span>
          <select className="mezon-field" value={draft.durationMin} onChange={(e) => set({ durationMin: Number(e.target.value) })}>
            {!DURATIONS.some(([value]) => value === draft.durationMin) && <option value={draft.durationMin}>{draft.durationMin} мин</option>}
            {DURATIONS.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1.5">
          <span className="mezon-form-label">{TOPIC[draft.kind].label}</span>
          <input className="mezon-field" value={draft.topic} maxLength={300} placeholder={TOPIC[draft.kind].placeholder} onChange={(e) => set({ topic: e.target.value })} />
        </label>
        <label className="space-y-1.5">
          <span className="mezon-form-label">Где</span>
          <input className="mezon-field" value={draft.place} maxLength={120} placeholder="Кабинет или Zoom" onChange={(e) => set({ place: e.target.value })} />
        </label>
      </div>
      <div className="space-y-1.5">
        <label className="mezon-form-label" htmlFor="meeting-interviewer">Кто проводит</label>
        <div className="flex flex-wrap items-center gap-2">
          {draft.interviewerIds.map((id) => (
            <span key={id} className="mezon-filter-chip apl-chip--tag">
              {interviewers.get(id) ?? `Сотрудник #${id}`}
              <button type="button" aria-label="Убрать" onClick={() => set({ interviewerIds: draft.interviewerIds.filter((x) => x !== id) })}>
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
          <select
            id="meeting-interviewer"
            className="mezon-field w-auto max-w-full"
            value=""
            onChange={(e) => e.target.value && set({ interviewerIds: [...draft.interviewerIds, Number(e.target.value)] })}
          >
            <option value="">Добавить сотрудника…</option>
            {meta?.interviewers
              .filter((x) => !draft.interviewerIds.includes(x.id))
              .map((x) => (
                <option key={x.id} value={x.id}>{x.name} · {x.position}</option>
              ))}
          </select>
        </div>
      </div>
      {conflicts.length > 0 && (
        <div className="rounded-lg bg-tint-orange px-3 py-2.5 text-[13px] text-[var(--text-warning)]" role="status">
          {conflicts.map((item) => (
            <p key={item.employeeId} className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{item.name}: {item.messages.join("; ")}</span>
            </p>
          ))}
        </div>
      )}
      <label className="flex items-center gap-2 text-[13px] text-text-secondary">
        <input type="checkbox" checked={draft.confirmed} onChange={(e) => set({ confirmed: e.target.checked })} />
        Соискатель подтвердил, что придёт
      </label>
    </div>
  );
}
