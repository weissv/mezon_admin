// src/components/applicants/applicantMeta.ts
// Подписи, цвета и небольшие правила показа для раздела «Соискатели»
import type { BadgeVariant } from "../ui/Badge";
import type {
  Applicant,
  ApplicantStage,
  MeetingBrief,
  MeetingKind,
  MeetingOutcome,
  TrialFormat,
  VacancyBrief,
  Verdict,
} from "../../types/applicant";
import { formatDateTime } from "../leads/leadMeta";

type Dot = "accent" | "warning" | "success" | "danger" | "neutral";

export const STAGE_META: Record<ApplicantStage, { label: string; chip: string; badge: BadgeVariant; dot: Dot; hint: string }> = {
  NEW: { label: "Новый", chip: "Новые", badge: "default", dot: "accent", hint: "Ещё не связались" },
  CONTACTED: { label: "Связались", chip: "Связались", badge: "warning", dot: "warning", hint: "Договариваемся о встрече" },
  INTERVIEW: { label: "Собеседование", chip: "Собеседование", badge: "purple", dot: "warning", hint: "Назначено или прошло" },
  TRIAL: { label: "Пробный этап", chip: "Пробный этап", badge: "purple", dot: "warning", hint: "Смотрим в деле" },
  DECISION: { label: "Решение", chip: "Решение", badge: "warning", dot: "warning", hint: "Обсуждаем условия и решаем" },
  HIRED: { label: "Принят", chip: "Приняты", badge: "success", dot: "success", hint: "Выходит на работу" },
  REJECTED: { label: "Не подошёл", chip: "Не подошли", badge: "danger", dot: "danger", hint: "Мы отказали" },
  DECLINED: { label: "Отказался сам", chip: "Отказались", badge: "neutral", dot: "neutral", hint: "Выбрал другое" },
  RESERVE: { label: "Резерв", chip: "Резерв", badge: "outline", dot: "neutral", hint: "Можно вернуться позже" },
};

export const OPEN_STAGES: ApplicantStage[] = ["NEW", "CONTACTED", "INTERVIEW", "TRIAL", "DECISION"];
export const CLOSED_STAGES: ApplicantStage[] = ["HIRED", "RESERVE", "DECLINED", "REJECTED"];

export const KIND_LABELS: Record<MeetingKind, string> = {
  INTERVIEW: "Собеседование",
  TRIAL_LESSON: "Пробный урок",
  TRIAL_DAY: "Пробный день",
};
export const DEFAULT_DURATION: Record<MeetingKind, number> = { INTERVIEW: 40, TRIAL_LESSON: 40, TRIAL_DAY: 480 };

export const OUTCOME_META: Record<MeetingOutcome, { label: string; badge: BadgeVariant }> = {
  PLANNED: { label: "Запланирована", badge: "outline" },
  ATTENDED: { label: "Прошла", badge: "success" },
  NO_SHOW: { label: "Не пришёл", badge: "danger" },
  CANCELLED: { label: "Предупредил, что не придёт", badge: "neutral" },
  RESCHEDULED: { label: "Перенесли", badge: "neutral" },
};

export const VERDICT_META: Record<Verdict, { label: string; badge: BadgeVariant }> = {
  FIT: { label: "Подходит", badge: "success" },
  UNSURE: { label: "Под вопросом", badge: "warning" },
  NOT_FIT: { label: "Не подходит", badge: "danger" },
};

export const TRIAL_LABELS: Record<TrialFormat, string> = {
  NONE: "Не нужна",
  LESSON: "Пробный урок",
  DAY: "Пробный день",
};

/** Подпись этапа с учётом вакансии: у учителя «Пробный урок», у администратора «Пробный день» */
export const stageLabel = (stage: ApplicantStage, vacancy?: VacancyBrief | null) =>
  stage === "TRIAL" && vacancy && vacancy.trialFormat !== "NONE" ? TRIAL_LABELS[vacancy.trialFormat] : STAGE_META[stage].label;

/** Шаги воронки: если по вакансии пробного этапа нет, его и не показываем */
export function funnelFor(applicant: { stage: ApplicantStage; vacancy: VacancyBrief | null }): ApplicantStage[] {
  const steps: ApplicantStage[] = ["NEW", "CONTACTED", "INTERVIEW", "TRIAL", "DECISION", "HIRED"];
  const hasTrial = applicant.stage === "TRIAL" || (applicant.vacancy !== null && applicant.vacancy.trialFormat !== "NONE");
  return hasTrial ? steps : steps.filter((step) => step !== "TRIAL");
}

export const meetingEnd = (m: { startsAt: string; durationMin: number }) => new Date(m.startsAt).getTime() + m.durationMin * 60_000;
export const awaitsResult = (m: Pick<MeetingBrief, "outcome" | "startsAt" | "durationMin">) =>
  m.outcome === "PLANNED" && meetingEnd(m) <= Date.now();

const isToday = (value: string) => new Date(value).toDateString() === new Date().toDateString();

export type StepTone = "danger" | "accent" | "warning" | "muted" | "default";

/** Что сейчас важно: внести итог, ближайшая встреча или назначить следующую */
export function nextStep(applicant: Pick<Applicant, "stage" | "meetings" | "closeReason" | "vacancy" | "trialPending">): { tone: StepTone; title: string; detail?: string } | null {
  const waiting = applicant.meetings.find(awaitsResult);
  if (waiting) return { tone: "danger", title: "Внесите итог встречи", detail: `${KIND_LABELS[waiting.kind].toLowerCase()}, ${formatDateTime(waiting.startsAt)}` };
  if (!OPEN_STAGES.includes(applicant.stage)) return applicant.closeReason ? { tone: "muted", title: applicant.closeReason } : null;
  const next = applicant.meetings.find((m) => m.outcome === "PLANNED");
  if (next) {
    return {
      tone: isToday(next.startsAt) ? "accent" : "default",
      title: `${KIND_LABELS[next.kind]}${isToday(next.startsAt) ? " сегодня" : ""}`,
      detail: `${formatDateTime(next.startsAt)}${next.confirmed ? " · подтверждено" : ""}`,
    };
  }
  if (applicant.meetings[applicant.meetings.length - 1]?.outcome === "NO_SHOW") return { tone: "warning", title: "Не пришёл: звать ли снова?" };
  if (applicant.stage === "NEW") return { tone: "warning", title: "Связаться" };
  if (applicant.stage === "DECISION") return { tone: "warning", title: "Принять решение" };
  const met = applicant.meetings.some((m) => m.outcome === "ATTENDED");
  if (applicant.trialPending && (met || applicant.stage === "TRIAL")) {
    return { tone: "warning", title: `Назначить ${applicant.vacancy?.trialFormat === "DAY" ? "пробный день" : "пробный урок"}` };
  }
  // Всё, что нужно по вакансии, уже прошло: осталось решить
  if (met) return { tone: "warning", title: "Решить, что дальше" };
  return { tone: "warning", title: "Назначить встречу" };
}

export const TONE_CLASS: Record<StepTone, string> = {
  danger: "text-[var(--text-danger)] font-medium",
  accent: "text-accent font-medium",
  warning: "text-[var(--text-warning)]",
  muted: "text-text-tertiary",
  default: "text-text-secondary",
};

export function formatSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} КБ` : `${(bytes / 1024 / 1024).toFixed(1)} МБ`;
}
