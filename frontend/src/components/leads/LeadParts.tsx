// src/components/leads/LeadParts.tsx
// Мелкие общие части раздела заявок: человек с инициалами и «что дальше» по заявке
import clsx from "clsx";
import { AlarmClock, CalendarClock, Clock3 } from "lucide-react";
import type { Lead } from "../../types/lead";
import {
  CLOSED_STATUSES,
  RESPONSE_SLA_MINUTES,
  formatDateTime,
  formatWaiting,
  initials,
  isOverdue,
  needsResponse,
  waitingMinutes,
} from "./leadMeta";

export function PersonChip({
  name,
  emptyLabel = "Не назначен",
  size = "md",
}: {
  name?: string | null;
  emptyLabel?: string;
  size?: "sm" | "md";
}) {
  return (
    <span className={clsx("mezon-person", size === "sm" && "mezon-person--sm")}>
      <span className={clsx("mezon-person__avatar", !name && "mezon-person__avatar--empty")} aria-hidden="true">
        {name ? initials(name) : ""}
      </span>
      <span className={clsx("mezon-person__name", !name && "text-text-tertiary")}>{name || emptyLabel}</span>
    </span>
  );
}

const isToday = (value: string) => new Date(value).toDateString() === new Date().toDateString();

type NextStepTone = "danger" | "warning" | "accent" | "muted" | "default";

/** Что сейчас важно по заявке: ждёт ответа, следующий шаг, встреча или исход */
export function describeNextStep(lead: Lead): { tone: NextStepTone; icon: typeof Clock3 | null; title: string; detail?: string } | null {
  if (needsResponse(lead)) {
    const minutes = waitingMinutes(lead.createdAt);
    return {
      tone: minutes > RESPONSE_SLA_MINUTES ? "danger" : "default",
      icon: Clock3,
      title: `Ждёт ответа ${formatWaiting(minutes)}`,
    };
  }
  if (CLOSED_STATUSES.includes(lead.status)) {
    return lead.status === "LOST" && lead.lostReason ? { tone: "muted", icon: null, title: lead.lostReason } : null;
  }
  if (lead.nextActionAt) {
    const overdue = isOverdue(lead.nextActionAt);
    return {
      tone: overdue ? "danger" : "default",
      icon: AlarmClock,
      title: lead.nextActionNote || "Связаться",
      detail: `${overdue ? "просрочено · " : ""}${formatDateTime(lead.nextActionAt)}`,
    };
  }
  if (lead.status === "MEETING_SCHEDULED" && lead.meetingAt) {
    return {
      tone: isToday(lead.meetingAt) ? "accent" : "default",
      icon: CalendarClock,
      title: isToday(lead.meetingAt) ? "Встреча сегодня" : "Встреча",
      detail: formatDateTime(lead.meetingAt),
    };
  }
  return { tone: "warning", icon: AlarmClock, title: "Шаг не запланирован" };
}

const TONE_CLASS: Record<NextStepTone, string> = {
  danger: "text-[var(--text-danger)]",
  warning: "text-[var(--text-warning)]",
  accent: "text-accent",
  muted: "text-text-tertiary",
  default: "text-text-secondary",
};

export function LeadNextStep({ lead, compact = false }: { lead: Lead; compact?: boolean }) {
  const step = describeNextStep(lead);
  if (!step) return compact ? null : <span className="text-text-quaternary">—</span>;
  const Icon = step.icon;
  const strong = step.tone === "danger" || step.tone === "accent";

  if (compact) {
    return (
      <p className={clsx("flex min-w-0 items-center gap-1.5 text-[12px]", TONE_CLASS[step.tone], strong && "font-medium")}>
        {Icon ? <Icon className="h-3.5 w-3.5 shrink-0" /> : null}
        <span className="truncate">
          {step.title}
          {step.detail ? ` · ${step.detail.replace("просрочено · ", "")}` : ""}
        </span>
      </p>
    );
  }

  return (
    <div className={clsx("flex min-w-0 items-start gap-2 text-[12.5px]", TONE_CLASS[step.tone])}>
      {Icon ? <Icon className="mt-[2px] h-3.5 w-3.5 shrink-0" /> : null}
      <div className="min-w-0">
        <p className={clsx("truncate", strong && "font-medium")}>{step.title}</p>
        {step.detail ? <p className={clsx("tabular-nums", step.tone !== "danger" && "text-text-tertiary")}>{step.detail}</p> : null}
      </div>
    </div>
  );
}
