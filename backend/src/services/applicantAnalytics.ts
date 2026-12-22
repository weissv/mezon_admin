// src/services/applicantAnalytics.ts
// Сводка по подбору: воронка, сорванные встречи, источники, причины. Чистый расчёт без базы.
import type { ApplicantMeetingKind, ApplicantMeetingOutcome, ApplicantStage } from "@prisma/client";
import { OPEN_STAGES } from "./applicantRules";

export interface AnalyticsApplicant {
  createdAt: Date;
  stage: ApplicantStage;
  source: string;
  closeReason: string | null;
  vacancy: { id: number; title: string } | null;
  meetings: Array<{ kind: ApplicantMeetingKind; outcome: ApplicantMeetingOutcome; startsAt: Date; confirmed: boolean }>;
}

/** Человек появился в день первого контакта: у перенесённых из таблицы карточка моложе первой встречи */
const appearedAt = (a: AnalyticsApplicant) => Math.min(a.createdAt.getTime(), ...a.meetings.map((m) => m.startsAt.getTime()));

const top = (values: Array<string | null>, limit = 6) => {
  const counts = new Map<string, number>();
  for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "ru")).slice(0, limit);
};

export function summarizeApplicants(all: AnalyticsApplicant[], from: Date | null, now = new Date()) {
  const start = from?.getTime() ?? 0;
  const cohort = all.filter((a) => appearedAt(a) >= start);
  const came = (a: AnalyticsApplicant) => a.meetings.some((m) => m.outcome === "ATTENDED");
  const tried = (a: AnalyticsApplicant) => a.meetings.some((m) => m.kind !== "INTERVIEW" && m.outcome === "ATTENDED");
  const hired = (a: AnalyticsApplicant) => a.stage === "HIRED";
  const count = (list: AnalyticsApplicant[], test: (a: AnalyticsApplicant) => boolean) => list.filter(test).length;

  // Встречи считаем по их дате: они могли пройти в этом периоде у того, кто появился раньше
  const meetings = all.flatMap((a) => a.meetings).filter((m) => m.startsAt.getTime() >= start && m.startsAt <= now);
  const outcomes = (list: typeof meetings) => ({
    held: list.filter((m) => m.outcome === "ATTENDED").length,
    noShow: list.filter((m) => m.outcome === "NO_SHOW").length,
  });

  const group = (key: (a: AnalyticsApplicant) => string) => {
    const groups = new Map<string, AnalyticsApplicant[]>();
    for (const a of cohort) groups.set(key(a), [...(groups.get(key(a)) ?? []), a]);
    return [...groups]
      .map(([label, list]) => ({ label, total: list.length, open: count(list, (a) => OPEN_STAGES.includes(a.stage)), came: count(list, came), hired: count(list, hired) }))
      .sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, "ru"));
  };

  return {
    total: cohort.length,
    funnel: { invited: count(cohort, (a) => a.meetings.length > 0), came: count(cohort, came), tried: count(cohort, tried), hired: count(cohort, hired) },
    meetings: {
      ...outcomes(meetings),
      cancelled: meetings.filter((m) => m.outcome === "CANCELLED").length,
      moved: meetings.filter((m) => m.outcome === "RESCHEDULED").length,
      noResult: meetings.filter((m) => m.outcome === "PLANNED").length,
      confirmed: outcomes(meetings.filter((m) => m.confirmed)),
      unconfirmed: outcomes(meetings.filter((m) => !m.confirmed)),
    },
    sources: group((a) => a.source),
    vacancies: group((a) => a.vacancy?.title ?? "Без вакансии"),
    rejectReasons: top(cohort.filter((a) => a.stage === "REJECTED").map((a) => a.closeReason)),
    declineReasons: top(cohort.filter((a) => a.stage === "DECLINED").map((a) => a.closeReason)),
  };
}
