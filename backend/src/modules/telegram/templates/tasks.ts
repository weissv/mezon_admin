// src/modules/telegram/templates/tasks.ts
// Поручение в Telegram: карточка исполнителя и карточка автора
import type { InlineKeyboardButton } from "telegraf/types";
import type { TaskEventType, TaskStatus } from "@prisma/client";
import type { TaskCard } from "../../../services/TaskService";
import { dayOf, formatDay, isLate, shiftDay, todayKey, weekdayOf } from "../../../services/taskRules";
import { erpLink } from "../config";
import { b, esc, i, lines, shortName } from "../format";
import type { OutgoingMessage } from "../notifier";

export type TaskSide = "owner" | "author";
export interface TaskNote {
  type: TaskEventType;
  text: string | null;
}

const STATUS_LINE: Record<TaskStatus, string> = {
  NEW: "⚪️ Не подтверждено",
  WORK: "🔵 В работе",
  CHECK: "🟡 Ждёт приёмки",
  DONE: "✅ Закрыто",
  CANCELLED: "✖️ Снято",
};
const NOTE_LABEL: Partial<Record<TaskEventType, string>> = { SUBMITTED: "Сдано", RETURNED: "Вернули", MOVED: "Перенос", CANCELLED: "Причина" };

export function renderTask(task: TaskCard, side: TaskSide, options: { headline?: string; note?: TaskNote | null; today?: string } = {}): OutgoingMessage {
  const today = options.today ?? todayKey();
  const due = dayOf(task.dueOn);
  const late = isLate(task, today);
  const note = options.note?.text ? NOTE_LABEL[options.note.type] : undefined;
  const text = lines(
    options.headline ? `${options.headline}\n` : null,
    `📌 <b>П-${task.id}</b> ${b(task.title)}`,
    task.result ? `Готово, когда: ${esc(task.result)}` : null,
    "",
    `📅 ${esc(formatDay(due))}${late ? " · <b>просрочено</b>" : due === today ? " · сегодня" : ""}${task.moves ? ` (был ${esc(formatDay(task.firstDueOn))})` : ""}`,
    side === "author" ? `👤 ${esc(shortName(task.owner)) || "Ответственный не выбран"}` : task.author ? `✍️ Поставил: ${esc(shortName(task.author))}` : null,
    STATUS_LINE[task.status],
    note ? `💬 ${note}: ${esc(options.note!.text)}` : null,
    side === "owner" && task.isImportant && (task.status === "NEW" || task.status === "WORK") ? i("Результат примет автор") : null
  );
  const button = (label: string, action: string): InlineKeyboardButton => ({ text: label, callback_data: `tk:${action}:${task.id}` });
  const rows: InlineKeyboardButton[][] = [];
  if (side === "owner" && task.status === "NEW") rows.push([button("👍 Беру в работу", "take"), button("⏳ Не успеваю", "late")]);
  if (side === "owner" && task.status === "WORK") rows.push([button("✅ Сдать", "sub"), button("⏳ Не успеваю", "late")]);
  if (side === "author" && task.status === "CHECK") rows.push([button("✅ Принять", "ok"), button("↩️ Вернуть", "back")]);
  const url = erpLink(`/tasks?id=${task.id}`);
  if (url) rows.push([{ text: "Открыть в ERP", url }]);
  return { text, keyboard: { inline_keyboard: rows } };
}

/** Шесть ближайших дней после срока (или после сегодня), без воскресений */
export function moveDays(task: Pick<TaskCard, "dueOn">, today = todayKey()): string[] {
  const from = dayOf(task.dueOn) > today ? dayOf(task.dueOn) : today;
  const days: string[] = [];
  for (let shift = 1; days.length < 6; shift++) {
    const day = shiftDay(from, shift);
    if (weekdayOf(day) !== 7) days.push(day);
  }
  return days;
}

export function moveKeyboard(task: TaskCard, today?: string) {
  const buttons = moveDays(task, today).map((day): InlineKeyboardButton => ({ text: formatDay(day), callback_data: `tk:mv:${task.id}:${day}` }));
  return { inline_keyboard: [buttons.slice(0, 2), buttons.slice(2, 4), buttons.slice(4, 6), [{ text: "« Назад", callback_data: `tk:show:${task.id}` } as InlineKeyboardButton]] };
}
