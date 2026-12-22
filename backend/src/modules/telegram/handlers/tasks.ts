// src/modules/telegram/handlers/tasks.ts
// Поручения в боте: уведомления, кнопки, ответы, напоминания о сроке и итог дня
import type { Context, Telegraf } from "telegraf";
import type { InlineKeyboardButton } from "telegraf/types";
import { prisma } from "../../../prisma";
import { TASK_ROLES, TaskService, canManage, isOwner, taskInclude, taskViewerOf, type TaskCard } from "../../../services/TaskService";
import { taskEvents } from "../../../services/taskEvents";
import { ACTIVE_TASK_STATUSES, OPEN_TASK_STATUSES, dateOf, dayOf, formatDay, isDay, isLate, reminderKind, todayKey } from "../../../services/taskRules";
import { AppError } from "../../../utils/errors";
import { formatSchoolDate, startOfSchoolDay } from "../../../utils/time";
import type { StaffUser } from "../auth";
import { chatIdOf, errorText, requireStaff } from "../context";
import { b, esc, lines, shortName } from "../format";
import { editEntityMessages, isBotReady, notifyUser, resolveRecipients, sendToChat, type EntityType, type OutgoingMessage } from "../notifier";
import { moveKeyboard, renderTask, type TaskNote, type TaskSide } from "../templates/tasks";
import { registerReplyHandler } from "./replies";

const viewer = (staff: Pick<StaffUser, "id" | "role" | "employeeId">) => taskViewerOf(staff, "TELEGRAM");

/** Последнее, что объясняет текущее состояние: результат, причина переноса или возврата */
async function noteOf(task: TaskCard): Promise<TaskNote | null> {
  const type = task.status === "CHECK" || task.status === "DONE" ? ["SUBMITTED"] : task.status === "CANCELLED" ? ["CANCELLED"] : ["RETURNED", "MOVED"];
  return prisma.taskEvent.findFirst({ where: { taskId: task.id, type: { in: type as TaskNote["type"][] } }, select: { type: true, text: true }, orderBy: { id: "desc" } });
}

const ref = (id: number) => ({ type: "task" as const, id });
const sideOf = (task: TaskCard, employeeId: number): TaskSide => (task.ownerId === employeeId ? "owner" : "author");

async function tell(id: number, side: TaskSide, headline: string): Promise<boolean> {
  const task = await TaskService.card(id);
  const userId = task[side]?.user?.id;
  return notifyUser(userId, "tasks", renderTask(task, side, { headline, note: await noteOf(task) }), ref(id));
}

/** Напоминание исполнителю. false — доставить не получилось */
export const sendTaskReminder = (id: number, headline: string) => tell(id, "owner", headline);

const commentLine = (note?: string) => `💬 <b>Новый комментарий</b>\n${esc(note)}`;
const OWNER_HEADLINES = { assigned: "🆕 <b>Вам поручение</b>", returned: "↩️ <b>Поручение вернули</b>", cancelled: "✖️ <b>Поручение сняли</b>" };
const AUTHOR_HEADLINES = { moved: "⏳ <b>Исполнитель перенёс срок</b>", submitted: "📥 <b>Сдано, ждёт вашей приёмки</b>" };

let subscribed = false;
export function subscribeTaskEvents() {
  if (subscribed) return;
  subscribed = true;
  taskEvents.on("toOwner", async ({ taskId, kind, note }) => void (await tell(taskId, "owner", kind === "comment" ? commentLine(note) : OWNER_HEADLINES[kind])));
  taskEvents.on("toAuthor", async ({ taskId, kind, note }) => void (await tell(taskId, "author", kind === "comment" ? commentLine(note) : AUTHOR_HEADLINES[kind])));
  taskEvents.on("changed", async ({ taskId }) => {
    if (!isBotReady()) return;
    const task = await TaskService.card(taskId);
    const note = await noteOf(task);
    await editEntityMessages(ref(taskId), (chatId) => {
      if (chatId === task.owner?.user?.telegramChatId) return renderTask(task, "owner", { note });
      if (chatId === task.author?.user?.telegramChatId) return renderTask(task, "author", { note });
      // Прежний ответственный: новых сведений о чужом поручении не показываем
      return { text: `📌 П-${taskId}: поручение передано другому сотруднику` };
    });
  });
}

// ─────────────────────────────────────────────────────────────
// Фоновые сообщения
// ─────────────────────────────────────────────────────────────
const REMINDERS = { soon: "⏰ <b>Скоро срок. Успеваете?</b>", today: "⏰ <b>Срок сегодня. Успеваете?</b>", late: "🔴 <b>Срок прошёл</b>" };

/** Утром: накануне срока, в день срока и на следующий день. Не чаще раза в день на поручение */
export async function remindTasks(now = new Date()) {
  const today = todayKey(now);
  const tasks = await prisma.task.findMany({
    where: {
      status: { in: ACTIVE_TASK_STATUSES },
      ownerId: { not: null },
      dueOn: { gte: dateOf(dayOf(new Date(dateOf(today).getTime() - 2 * 86_400_000))), lte: dateOf(dayOf(new Date(dateOf(today).getTime() + 2 * 86_400_000))) },
      OR: [{ remindedOn: null }, { remindedOn: { lt: dateOf(today) } }],
    },
    select: { id: true, status: true, dueOn: true },
  });
  let sent = 0;
  for (const task of tasks) {
    const kind = reminderKind(task, today);
    if (!kind) continue;
    if (await sendTaskReminder(task.id, REMINDERS[kind])) sent++;
    await prisma.task.update({ where: { id: task.id }, data: { remindedOn: dateOf(today) } });
  }
  return sent;
}

const ROWS = 8;
const block = (title: string, tasks: TaskCard[], extra: (task: TaskCard) => string = () => "") =>
  tasks.length
    ? lines("", `${title} (${tasks.length})`, ...tasks.slice(0, ROWS).map((t) => `П-${t.id} ${esc(t.title)} — ${esc(shortName(t.owner)) || "не назначен"}${extra(t)}`), tasks.length > ROWS ? `…и ещё ${tasks.length - ROWS}` : null)
    : null;

/** Итог дня автору: только то, что он поручил другим. null — сообщать нечего */
export async function buildTaskDigest(employeeId: number, now = new Date()): Promise<OutgoingMessage | null> {
  const today = todayKey(now);
  const since = startOfSchoolDay(now);
  const others = { authorId: employeeId, OR: [{ ownerId: null }, { ownerId: { not: employeeId } }] };
  const [open, closed, moved] = await Promise.all([
    prisma.task.findMany({ where: { ...others, status: { in: OPEN_TASK_STATUSES } }, include: taskInclude, orderBy: [{ dueOn: "asc" }, { id: "asc" }] }),
    prisma.task.findMany({ where: { ...others, status: "DONE", closedAt: { gte: since } }, include: taskInclude, orderBy: { id: "asc" } }),
    prisma.taskEvent.findMany({ where: { type: "MOVED", createdAt: { gte: since }, task: { authorId: employeeId } }, select: { taskId: true, authorId: true } }),
  ]);
  const movedByOwner = new Set(moved.filter((x) => x.authorId !== employeeId).map((x) => x.taskId));
  const check = open.filter((t) => t.status === "CHECK");
  const late = open.filter((t) => isLate(t, today));
  const active = open.filter((t) => t.status !== "CHECK" && !isLate(t, today));
  const warned = active.filter((t) => movedByOwner.has(t.id));
  const dueToday = active.filter((t) => dayOf(t.dueOn) === today);
  const fresh = active.filter((t) => t.status === "NEW" && dayOf(t.dueOn) !== today);
  const parts = [
    block("📥 <b>Ждут вашей приёмки</b>", check),
    block("🔴 <b>Просрочено</b>", late, (t) => `, срок ${esc(formatDay(t.dueOn))}`),
    block("🟠 <b>Срок сегодня, ещё не сдано</b>", dueToday),
    block("⏳ <b>Предупредили и перенесли</b>", warned, (t) => `, теперь ${esc(formatDay(t.dueOn))}`),
    block("⚪️ <b>Не подтвердили</b>", fresh),
    block("✅ <b>Закрыто сегодня</b>", closed),
  ].filter((part) => part !== null);
  if (!parts.length) return null;
  const buttons = check.slice(0, 5).map((t): InlineKeyboardButton[] => [{ text: `📥 П-${t.id}: ${t.title}`.slice(0, 50), callback_data: `tk:card:${t.id}` }]);
  return { text: lines(`🌆 <b>Поручения: итог дня</b>\n${esc(formatSchoolDate(now))}`, ...parts), keyboard: buttons.length ? { inline_keyboard: buttons } : undefined };
}

export async function sendTaskDigests(now = new Date()) {
  const recipients = await resolveRecipients({ category: "taskDigest", roles: TASK_ROLES });
  const users = await prisma.user.findMany({ where: { id: { in: recipients.flatMap((x) => (x.userId ? [x.userId] : [])) } }, select: { id: true, employeeId: true } });
  let sent = 0;
  for (const { chatId, userId } of recipients) {
    const employeeId = users.find((x) => x.id === userId)?.employeeId;
    const digest = employeeId ? await buildTaskDigest(employeeId, now) : null;
    if (digest && (await sendToChat(chatId, digest))) sent++;
  }
  return sent;
}

// ─────────────────────────────────────────────────────────────
// «Мой день» и /tasks
// ─────────────────────────────────────────────────────────────
const myOpen = (employeeId: number) =>
  prisma.task.findMany({ where: { ownerId: employeeId, status: { in: ACTIVE_TASK_STATUSES } }, include: taskInclude, orderBy: [{ dueOn: "asc" }, { id: "asc" }] });

export async function tasksSection(user: Pick<StaffUser, "role" | "employeeId">, now: Date) {
  if (!TASK_ROLES.includes(user.role)) return null;
  const today = todayKey(now);
  const [mine, check] = await Promise.all([myOpen(user.employeeId), prisma.task.count({ where: { authorId: user.employeeId, status: "CHECK" } })]);
  const urgent = mine.filter((t) => dayOf(t.dueOn) <= today);
  const rows = [
    ...urgent.slice(0, ROWS).map((t) => `${isLate(t, today) ? "🔴" : "📅"} П-${t.id} ${esc(t.title)}`),
    mine.length > Math.min(urgent.length, ROWS) ? `Всего открытых: ${b(mine.length)} — /tasks` : null,
    check ? `📥 Ждут вашей приёмки: ${b(check)}` : null,
  ].filter((row): row is string => row !== null);
  return rows.length ? { title: "📌 Поручения", rows } : null;
}

export async function buildMyTasks(staff: Pick<StaffUser, "employeeId">, now = new Date()): Promise<OutgoingMessage> {
  const today = todayKey(now);
  const [mine, check] = await Promise.all([
    myOpen(staff.employeeId),
    prisma.task.findMany({ where: { authorId: staff.employeeId, status: "CHECK" }, include: taskInclude, orderBy: { id: "asc" }, take: 10 }),
  ]);
  const button = (icon: string) => (t: TaskCard): InlineKeyboardButton[] => [{ text: `${icon} П-${t.id}: ${t.title}`.slice(0, 50), callback_data: `tk:card:${t.id}` }];
  return {
    text: lines(
      b("Мои поручения"),
      ...(mine.length ? mine.slice(0, 20).map((t) => `${isLate(t, today) ? "🔴" : "•"} П-${t.id} ${esc(t.title)} — ${esc(formatDay(t.dueOn))}`) : ["Открытых поручений нет"]),
      check.length ? `\n${b("Ждут вашей приёмки")}` : null,
      ...check.map((t) => `П-${t.id} ${esc(t.title)} — ${esc(shortName(t.owner))}`)
    ),
    keyboard: { inline_keyboard: [...check.map(button("📥")), ...mine.slice(0, 10).map(button("📌"))] },
  };
}

// ─────────────────────────────────────────────────────────────
// Кнопки, команды, ответы
// ─────────────────────────────────────────────────────────────
const dotted = (day: string) => day.split("-").reverse().join(".");

export function registerTaskHandlers(bot: Telegraf) {
  const act = (pattern: RegExp, run: (id: number, staff: StaffUser, ctx: Context & { match: RegExpExecArray }) => Promise<string>) =>
    bot.action(pattern, async (ctx) => {
      const staff = await requireStaff(ctx, TASK_ROLES);
      if (!staff) return;
      const id = Number(ctx.match[1]);
      try {
        await ctx.answerCbQuery(await run(id, staff, ctx as never));
      } catch (error) {
        await ctx.answerCbQuery(errorText(error).slice(0, 190), { show_alert: true }).catch(() => undefined);
        // Поручение могли изменить в ERP: показываем в этом сообщении, как есть сейчас
        if (error instanceof AppError) await show(id, staff, ctx).catch(() => undefined);
      }
    });

  const show = async (id: number, staff: StaffUser, ctx: Context) => {
    const task = await TaskService.card(id, viewer(staff));
    const card = renderTask(task, sideOf(task, staff.employeeId), { note: await noteOf(task) });
    await ctx.editMessageText(card.text, { parse_mode: "HTML", reply_markup: card.keyboard, link_preview_options: { is_disabled: true } }).catch(() => undefined);
  };

  /** Просим ответить текстом; ответ на это сообщение попадёт в нужный обработчик */
  const askText = async (ctx: Context, type: EntityType, id: number, text: string) => {
    const chatId = chatIdOf(ctx);
    if (chatId) await sendToChat(chatId, { text, forceReply: true }, { type, id });
  };

  act(/^tk:take:(\d+)$/, async (id, staff) => {
    await TaskService.take(id, viewer(staff));
    return "Записано: в работе";
  });
  act(/^tk:sub:(\d+)$/, async (id, staff, ctx) => {
    const task = await TaskService.card(id, viewer(staff));
    if (!isOwner(task, viewer(staff)) || !ACTIVE_TASK_STATUSES.includes(task.status)) throw new AppError("Это поручение уже сдано или передано", 409, "CONFLICT");
    await askText(ctx, "task-submit", id, `✅ Сдаём <b>П-${id}</b> ${esc(task.title)}\n\nОтветьте на это сообщение: что сделано? Можно приложить ссылку.`);
    return "";
  });
  act(/^tk:late:(\d+)$/, async (id, staff, ctx) => {
    const task = await TaskService.card(id, viewer(staff));
    if (!isOwner(task, viewer(staff)) || !ACTIVE_TASK_STATUSES.includes(task.status)) throw new AppError("Срок этого поручения уже не перенести", 409, "CONFLICT");
    await ctx.editMessageReplyMarkup(moveKeyboard(task));
    return "Выберите новый срок. Другую дату можно указать в ERP";
  });
  act(/^tk:mv:(\d+):(\d{4}-\d{2}-\d{2})$/, async (id, staff, ctx) => {
    const day = ctx.match[2];
    const task = await TaskService.card(id, viewer(staff));
    if (!isDay(day)) return "Неверная дата";
    await askText(ctx, "task-move", id, `Новый срок: ${dotted(day)}\n⏳ <b>П-${id}</b> ${esc(task.title)}\n\nОтветьте на это сообщение: почему не получается и что нужно?`);
    await show(id, staff, ctx);
    return "";
  });
  act(/^tk:show:(\d+)$/, async (id, staff, ctx) => {
    await show(id, staff, ctx);
    return "";
  });
  act(/^tk:ok:(\d+)$/, async (id, staff) => {
    await TaskService.approve(id, viewer(staff));
    return "Принято, поручение закрыто";
  });
  act(/^tk:back:(\d+)$/, async (id, staff, ctx) => {
    const task = await TaskService.card(id, viewer(staff));
    if (!canManage(task, viewer(staff)) || task.status !== "CHECK") throw new AppError("Это поручение уже не ждёт приёмки", 409, "CONFLICT");
    await askText(ctx, "task-return", id, `↩️ Возвращаем <b>П-${id}</b> ${esc(task.title)}\n\nОтветьте на это сообщение: чего не хватает?`);
    return "";
  });
  act(/^tk:card:(\d+)$/, async (id, staff, ctx) => {
    if (ctx.chat?.type !== "private") return "Откройте в личном чате с ботом";
    const task = await TaskService.card(id, viewer(staff));
    await sendToChat(chatIdOf(ctx)!, renderTask(task, sideOf(task, staff.employeeId), { note: await noteOf(task) }), ref(id));
    return "";
  });

  const list = async (ctx: Context) => {
    const staff = await requireStaff(ctx, TASK_ROLES);
    if (!staff) return;
    if (ctx.chat?.type !== "private") return void (await ctx.reply("Поручения доступны в личном чате с ботом."));
    const message = await buildMyTasks(staff);
    await ctx.reply(message.text, { parse_mode: "HTML", reply_markup: message.keyboard });
  };
  bot.command("tasks", list);
  bot.hears("📌 Поручения", list);

  const onReply = (type: EntityType, run: (id: number, text: string, staff: StaffUser, prompt: string) => Promise<string>) =>
    registerReplyHandler(type, async (ctx, message, text) => {
      const staff = await requireStaff(ctx, TASK_ROLES);
      if (!staff) return;
      const original = (ctx.message as { reply_to_message?: { text?: string } }).reply_to_message?.text ?? "";
      const answer = await run(message.entityId, text.slice(0, 2000), staff, original).catch(errorText);
      await ctx.reply(answer, { reply_parameters: { message_id: ctx.message.message_id } });
    });

  onReply("task", async (id, text, staff) => {
    await TaskService.comment(id, text, viewer(staff));
    return "💬 Комментарий добавлен в поручение";
  });
  onReply("task-submit", async (id, text, staff) => {
    const { status } = await TaskService.submit(id, text, viewer(staff));
    return status === "CHECK" ? "📥 Сдано. Ждём приёмки автора" : "✅ Сдано, поручение закрыто";
  });
  onReply("task-return", async (id, text, staff) => {
    await TaskService.giveBack(id, text, viewer(staff));
    return "↩️ Вернули исполнителю";
  });
  onReply("task-move", async (id, text, staff, prompt) => {
    const [, day, month, year] = /^Новый срок: (\d{2})\.(\d{2})\.(\d{4})/.exec(prompt) ?? [];
    if (!year) return "Не понял новый срок. Нажмите «Не успеваю» ещё раз";
    await TaskService.move(id, `${year}-${month}-${day}`, text, viewer(staff));
    return `⏳ Срок перенесён на ${dotted(`${year}-${month}-${day}`)}, автор предупреждён`;
  });
}
