// src/components/applicants/journalMeta.ts
// Журнал собеседований: строки, итоги и ввод времени — без React, чтобы правила было легко проверить
import type { AgendaNote, CalendarMeeting, QuickResult } from "../../types/applicant";
import { KIND_LABELS, OUTCOME_META, VERDICT_META, awaitsResult } from "./applicantMeta";

export type JournalRow =
  | { type: "meeting"; key: string; startsAt: string; meeting: CalendarMeeting; isLast: boolean }
  | { type: "note"; key: string; startsAt: string; note: AgendaNote };

export type RowTone = "plan" | "await" | "good" | "maybe" | "bad" | "off";

/** «920», «9.20», «9 20», «9» → «09:20», «09:00»; непонятное — null */
export function parseTime(value: string): string | null {
  const text = value.trim();
  const match = /^(\d{1,2})\s*[:.,\-\s]\s*(\d{2})$/.exec(text) ?? /^(\d{1,2})(\d{2})$/.exec(text) ?? /^(\d{1,2})()$/.exec(text);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2] || 0);
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** Местная дата: «2026-12-22» */
export const dayKey = (value: string | Date) => {
  const d = new Date(value);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export const timeOf = (value: string | Date) => {
  const d = new Date(value);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const toIso = (day: string, time: string) => new Date(`${day}T${time}:00`).toISOString();

export function buildRows(meetings: CalendarMeeting[], notes: AgendaNote[]): JournalRow[] {
  const last = new Map<number, string>();
  for (const m of meetings) {
    const known = last.get(m.applicant.id);
    if (!known || m.startsAt > known) last.set(m.applicant.id, m.startsAt);
  }
  const rows: JournalRow[] = [
    ...meetings.map((meeting) => ({
      type: "meeting" as const,
      key: `m${meeting.id}`,
      startsAt: meeting.startsAt,
      meeting,
      isLast: last.get(meeting.applicant.id) === meeting.startsAt,
    })),
    ...notes.map((note) => ({ type: "note" as const, key: `n${note.id}`, startsAt: note.startsAt, note })),
  ];
  return rows.sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.key.localeCompare(b.key));
}

/** Дни по порядку; сегодняшний есть всегда, чтобы было куда писать */
export function groupByDay(rows: JournalRow[], today: string | null): Array<{ day: string; rows: JournalRow[] }> {
  const days = new Map<string, JournalRow[]>();
  if (today) days.set(today, []);
  for (const row of rows) {
    const key = dayKey(row.startsAt);
    days.set(key, [...(days.get(key) ?? []), row]);
  }
  return [...days].map(([day, list]) => ({ day, rows: list })).sort((a, b) => a.day.localeCompare(b.day));
}

/** Что показать в колонке «Итог» */
export function rowStatus(row: Extract<JournalRow, { type: "meeting" }>): { label: string; tone: RowTone } {
  const { meeting, isLast } = row;
  if (awaitsResult(meeting)) return { label: "Внести итог", tone: "await" };
  if (meeting.outcome === "PLANNED") return { label: "", tone: "plan" };
  if (isLast && meeting.applicant.stage === "HIRED") return { label: "Принят", tone: "good" };
  if (isLast && meeting.applicant.stage === "DECLINED") return { label: "Отказался сам", tone: "off" };
  if (meeting.outcome === "ATTENDED" && meeting.verdict) {
    return { label: VERDICT_META[meeting.verdict].label, tone: meeting.verdict === "FIT" ? "good" : meeting.verdict === "UNSURE" ? "maybe" : "bad" };
  }
  if (meeting.outcome === "ATTENDED") return { label: "Прошла", tone: "good" };
  if (meeting.outcome === "CANCELLED") return { label: "Отменилась", tone: "off" };
  return { label: OUTCOME_META[meeting.outcome].label, tone: meeting.outcome === "NO_SHOW" ? "bad" : "off" };
}

export type ResultChoice = QuickResult | "MOVE" | "NEXT" | "CLEAR";

/** Варианты в выпадающем списке итога: до встречи — только отмена и перенос */
export function resultChoices(meeting: CalendarMeeting, now = Date.now()): Array<{ group: string; items: Array<[ResultChoice, string]> }> {
  if (meeting.outcome === "RESCHEDULED") return [{ group: "Дальше", items: [["NEXT", "Назначить ещё встречу…"]] }];
  const future = new Date(meeting.startsAt).getTime() > now;
  const planned = meeting.outcome === "PLANNED";
  return [
    ...(future ? [] : [{ group: "Встреча прошла", items: [["FIT", "Подходит"], ["UNSURE", "Под вопросом"], ["NOT_FIT", "Не подходит"], ["HIRED", "Принят на работу"]] as Array<[ResultChoice, string]> }]),
    {
      group: "Не получилось",
      items: [...(future ? [] : ([["NO_SHOW", "Не пришёл"]] as Array<[ResultChoice, string]>)), ["CANCELLED", "Встреча отменилась"], ["DECLINED", "Отказался сам"]],
    },
    {
      group: "Дальше",
      items: [
        ...(planned ? ([["MOVE", "Перенести…"]] as Array<[ResultChoice, string]>) : ([["NEXT", "Назначить ещё встречу…"], ["CLEAR", "Убрать итог"]] as Array<[ResultChoice, string]>)),
      ],
    },
  ];
}

/** Нужен ли после «подходит» пробный этап — и какой */
export function nextKind(meeting: CalendarMeeting): "INTERVIEW" | "TRIAL_LESSON" | "TRIAL_DAY" {
  const format = meeting.applicant.vacancy?.trialFormat;
  if (meeting.kind !== "INTERVIEW" || meeting.verdict !== "FIT") return "INTERVIEW";
  return format === "LESSON" ? "TRIAL_LESSON" : format === "DAY" ? "TRIAL_DAY" : "INTERVIEW";
}

export const kindTag = (meeting: CalendarMeeting) =>
  meeting.kind === "INTERVIEW" ? meeting.topic ?? "" : [KIND_LABELS[meeting.kind], meeting.topic].filter(Boolean).join(" · ");

/** Поиск по имени, телефону, должности и комментарию */
export function matchesRow(row: JournalRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (row.type === "note") return [row.note.title, row.note.comment].some((x) => x?.toLowerCase().includes(q));
  const { applicant, summary, topic } = row.meeting;
  const digits = q.replace(/\D/g, "");
  return (
    [applicant.fullName, applicant.vacancy?.title, summary, topic].some((x) => x?.toLowerCase().includes(q)) ||
    (digits.length >= 3 && [applicant.phone, applicant.phoneExtra].some((x) => x?.includes(digits)))
  );
}
