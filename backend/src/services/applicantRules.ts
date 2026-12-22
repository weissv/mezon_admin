// src/services/applicantRules.ts
// Правила воронки соискателей без обращения к базе: этапы, пробный этап, причины, критерии оценки.
import type {
  ApplicantMeetingKind,
  ApplicantMeetingOutcome,
  ApplicantStage,
  ApplicantVerdict,
  TrialFormat,
  VacancyCategory,
} from "@prisma/client";
import { ValidationError } from "../utils/errors";

export const APPLICANT_STAGE_LABELS: Record<ApplicantStage, string> = {
  NEW: "Новый",
  CONTACTED: "Связались",
  INTERVIEW: "Собеседование",
  TRIAL: "Пробный этап",
  DECISION: "Решение",
  HIRED: "Принят",
  REJECTED: "Не подошёл",
  DECLINED: "Отказался сам",
  RESERVE: "Резерв",
};

export const MEETING_KIND_LABELS: Record<ApplicantMeetingKind, string> = {
  INTERVIEW: "Собеседование",
  TRIAL_LESSON: "Пробный урок",
  TRIAL_DAY: "Пробный день",
};

export const MEETING_OUTCOME_LABELS: Record<ApplicantMeetingOutcome, string> = {
  PLANNED: "Запланирована",
  ATTENDED: "Встреча прошла",
  NO_SHOW: "Не пришёл",
  CANCELLED: "Предупредил, что не придёт",
  RESCHEDULED: "Перенесли",
};

export const VERDICT_LABELS: Record<ApplicantVerdict, string> = {
  FIT: "Подходит",
  UNSURE: "Под вопросом",
  NOT_FIT: "Не подходит",
};

export const OPEN_STAGES: ApplicantStage[] = ["NEW", "CONTACTED", "INTERVIEW", "TRIAL", "DECISION"];
export const CLOSED_STAGES: ApplicantStage[] = ["HIRED", "REJECTED", "DECLINED", "RESERVE"];

export const APPLICANT_SOURCES = [
  "Сайт",
  "Telegram",
  "hh.uz",
  "OLX",
  "Instagram",
  "Рекомендация",
  "Звонок",
  "Пришёл сам",
  "Другое",
] as const;

/** Критерии зависят от того, кого и как смотрим: у администратора нет «контакта с классом» */
export const MEETING_CRITERIA: Record<VacancyCategory, Record<ApplicantMeetingKind, string[]>> = {
  TEACHING: {
    INTERVIEW: ["Знание предмета", "Опыт", "Речь", "Мотивация"],
    TRIAL_LESSON: ["Знание предмета", "Методика", "Речь", "Контакт с классом"],
    TRIAL_DAY: ["Работа с детьми", "Речь", "Организованность", "Работа с коллегами"],
  },
  STAFF: {
    INTERVIEW: ["Опыт по задачам", "Общение", "Организованность", "Мотивация"],
    TRIAL_LESSON: ["Знание предмета", "Методика", "Речь", "Контакт с классом"],
    TRIAL_DAY: ["Справляется с задачами", "Общение", "Организованность", "Работа с коллегами"],
  },
};

const COMMON_REJECT = ["Не хватает опыта", "Не пришёл на встречу", "Не выходит на связь", "Вакансия закрыта"];

export const REJECT_REASONS: Record<VacancyCategory, string[]> = {
  TEACHING: ["Слабое знание предмета", "Слабый пробный урок", "Речь и язык преподавания", ...COMMON_REJECT],
  STAFF: ["Не справится с задачами", "Слабый пробный день", ...COMMON_REJECT],
};

export const DECLINE_REASONS = [
  "Далеко ехать",
  "Зарплата",
  "График работы",
  "Другое предложение",
  "Личные обстоятельства",
  "Без объяснения",
];

export interface StageSubject {
  stage: ApplicantStage;
  closeReason: string | null;
  trialSkipReason: string | null;
  vacancy: { trialFormat: TrialFormat } | null;
  meetings: Array<{ kind: ApplicantMeetingKind; outcome: ApplicantMeetingOutcome }>;
}

export interface StageChange {
  stage: ApplicantStage;
  closeReason?: string | null;
  trialSkipReason?: string | null;
}

const isTrial = (kind: ApplicantMeetingKind) => kind !== "INTERVIEW";

/**
 * Нужен ли ещё пробный этап: вакансия его требует, он не состоялся и его не отменили с причиной.
 * Вакансии без пробного этапа (медсестра, бухгалтер) сюда не попадают.
 */
export function trialPending(subject: Pick<StageSubject, "trialSkipReason" | "vacancy" | "meetings">): boolean {
  if (!subject.vacancy || subject.vacancy.trialFormat === "NONE" || subject.trialSkipReason) return false;
  return !subject.meetings.some((m) => isTrial(m.kind) && m.outcome === "ATTENDED");
}

export const trialName = (format: TrialFormat) => (format === "DAY" ? "пробный день" : "пробный урок");

/** Проверяет переход и возвращает поля для записи */
export function planStageChange(subject: StageSubject, change: StageChange) {
  const { stage } = change;
  const trialSkipReason =
    change.trialSkipReason !== undefined ? change.trialSkipReason : subject.trialSkipReason;

  if ((stage === "DECISION" || stage === "HIRED") && trialPending({ ...subject, trialSkipReason })) {
    throw new ValidationError(
      `Сначала нужен ${trialName(subject.vacancy!.trialFormat)}. Если решаете без него — укажите причину`,
      { trialSkipReason: ["Укажите причину"] }
    );
  }

  const closing = stage === "REJECTED" || stage === "DECLINED" || stage === "RESERVE";
  const carried = stage === subject.stage ? subject.closeReason : null;
  const closeReason = closing ? (change.closeReason !== undefined ? change.closeReason : carried) : null;
  if ((stage === "REJECTED" || stage === "DECLINED") && !closeReason) {
    throw new ValidationError("Укажите причину", { closeReason: ["Укажите причину"] });
  }

  return { stage, closeReason, trialSkipReason };
}

/** Назначенная встреча двигает этап вперёд, но никогда не откатывает его назад */
export function stageAfterScheduling(current: ApplicantStage, kind: ApplicantMeetingKind): ApplicantStage {
  const target: ApplicantStage = isTrial(kind) ? "TRIAL" : "INTERVIEW";
  // Человека из резерва или закрытой карточки снова позвали — возвращаем в работу
  if (current === "RESERVE" || current === "REJECTED" || current === "DECLINED") return target;
  if (current === "HIRED") return current;
  return OPEN_STAGES.indexOf(target) > OPEN_STAGES.indexOf(current) ? target : current;
}

/** Итоги, которые ставятся одним выбором в журнале */
export const QUICK_RESULTS = ["FIT", "UNSURE", "NOT_FIT", "NO_SHOW", "CANCELLED", "DECLINED", "HIRED"] as const;
export type QuickResult = (typeof QUICK_RESULTS)[number];

export interface QuickMeeting {
  id: number;
  kind: ApplicantMeetingKind;
  outcome: ApplicantMeetingOutcome;
  startsAt: Date;
}

/**
 * Что записать, если в журнале выбрали только итог (null — итог убрали).
 * Этап человека меняет лишь его последняя встреча: правка старой строки не откатывает воронку.
 */
export function planQuickResult(
  subject: Omit<StageSubject, "meetings"> & { meetings: QuickMeeting[] },
  meetingId: number,
  result: QuickResult | null,
  now = new Date()
): { outcome: ApplicantMeetingOutcome; verdict: ApplicantVerdict | null; change: StageChange | null } {
  const meeting = subject.meetings.find((m) => m.id === meetingId)!;
  const future = meeting.startsAt > now;
  if (future && result && result !== "CANCELLED" && result !== "DECLINED") {
    throw new ValidationError("Встреча ещё не началась: пока можно только отменить её или перенести");
  }

  const outcome: ApplicantMeetingOutcome =
    result === null ? "PLANNED"
    : result === "NO_SHOW" || result === "CANCELLED" ? result
    : result === "DECLINED" && future ? "CANCELLED"
    : "ATTENDED";
  const verdict = result === "FIT" || result === "UNSURE" || result === "NOT_FIT" ? result : result === "HIRED" ? "FIT" : null;

  // «Принят» и «отказался» — решение о человеке, а не только о встрече
  const decides = result === "HIRED" || result === "DECLINED";
  const isLast = !subject.meetings.some((m) => m.id !== meetingId && m.startsAt > meeting.startsAt);
  if (!isLast && !decides) return { outcome, verdict, change: null };

  const meetings = subject.meetings.map((m) => (m.id === meetingId ? { ...m, outcome } : m));
  const back: ApplicantStage = isTrial(meeting.kind) ? "TRIAL" : "INTERVIEW";
  const change: StageChange =
    result === "HIRED" ? { stage: "HIRED" }
    : result === "NOT_FIT" ? { stage: "REJECTED", closeReason: "Не подошёл по итогам встречи" }
    : result === "DECLINED" ? { stage: "DECLINED", closeReason: "Без объяснения" }
    : result === "FIT" ? { stage: trialPending({ ...subject, meetings }) ? "TRIAL" : "DECISION" }
    : { stage: back };
  return { outcome, verdict, change };
}

/** Встреча закончилась, а итог не внесён */
export function awaitsResult(meeting: { outcome: ApplicantMeetingOutcome; startsAt: Date; durationMin: number }, now = new Date()) {
  return meeting.outcome === "PLANNED" && meeting.startsAt.getTime() + meeting.durationMin * 60_000 <= now.getTime();
}

const toMinutes = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};

/** Пересекаются ли отрезки времени внутри одного дня, минуты от полуночи */
export function overlapsLesson(startMin: number, durationMin: number, lesson: { startTime: string; endTime: string }) {
  return startMin < toMinutes(lesson.endTime) && toMinutes(lesson.startTime) < startMin + durationMin;
}
