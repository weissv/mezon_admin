// src/services/TaskService.ts
// Поручения: журнал, переходы, регулярные. Все чтения и изменения проходят через TaskViewer.
import { Prisma, type ActivityVia, type Role, type TaskEventType, type TaskStatus } from "@prisma/client";
import { prisma } from "../prisma";
import { AppError, AuthorizationError, ConflictError, ValidationError } from "../utils/errors";
import type { NewTaskInput, TemplateInput, UpdateTaskInput } from "../schemas/task.schema";
import { employeeName } from "./LeadService";
import { taskEvents } from "./taskEvents";
import { ACTIVE_TASK_STATUSES, OPEN_TASK_STATUSES, dateOf, dayOf, dueDays, formatDay, isLate, markOf, nextDueDay, todayKey } from "./taskRules";

/** Кому открыт раздел и кого можно назначить ответственным */
export const TASK_ROLES: Role[] = ["DEVELOPER", "DIRECTOR", "DEPUTY", "ADMIN", "ACCOUNTANT", "ZAVHOZ"];
/** Видят поручения всех, кроме закрытых */
const MANAGER_ROLES: Role[] = ["DEVELOPER", "DIRECTOR", "DEPUTY"];

export interface TaskViewer {
  userId: number;
  employeeId: number;
  role: Role;
  via: ActivityVia;
}
export const taskViewerOf = (user: { id: number; role: string; employeeId: number | null }, via: ActivityVia = "WEB"): TaskViewer => ({
  userId: user.id,
  employeeId: user.employeeId ?? 0,
  role: user.role as Role,
  via,
});

const person = { select: { id: true, firstName: true, lastName: true, user: { select: { id: true, telegramChatId: true } } } } as const;
export const taskInclude = {
  owner: person,
  author: person,
  maintenanceRequest: { select: { id: true, title: true, status: true } },
} satisfies Prisma.TaskInclude;
export type TaskCard = Prisma.TaskGetPayload<{ include: typeof taskInclude }>;

/** Закрытое видят автор, ответственный и директор — даже разработчику с полным доступом оно не показывается */
export function visibleTasks(viewer: Pick<TaskViewer, "employeeId" | "role">): Prisma.TaskWhereInput {
  if (viewer.role === "DIRECTOR") return {};
  const own: Prisma.TaskWhereInput[] = [{ ownerId: viewer.employeeId }, { authorId: viewer.employeeId }];
  return { OR: MANAGER_ROLES.includes(viewer.role) ? [...own, { isPrivate: false }] : own };
}

export const isOwner = (task: { ownerId: number | null }, viewer: Pick<TaskViewer, "employeeId">) => task.ownerId === viewer.employeeId;
/** Менять условия и принимать: автор или директор; поручение без автора ведут руководители */
export const canManage = (task: { authorId: number | null }, viewer: Pick<TaskViewer, "employeeId" | "role">) =>
  task.authorId === viewer.employeeId || viewer.role === "DIRECTOR" || (task.authorId === null && MANAGER_ROLES.includes(viewer.role));

const notFound = (message: string) => new AppError(message, 404, "NOT_FOUND");
const CLOSED_LIMIT = 200;
const HISTORY = 6;

class TaskServiceClass {
  // ───────────────────────── Чтение ─────────────────────────
  async people() {
    const users = await prisma.user.findMany({
      where: { role: { in: TASK_ROLES }, deletedAt: null, employee: { status: "ACTIVE", fireDate: null } },
      select: { telegramChatId: true, telegramUsername: true, employee: { select: { id: true, firstName: true, lastName: true, middleName: true, position: true } } },
    });
    const count = new Map<string, number>();
    for (const { employee } of users) count.set(employee.firstName.trim(), (count.get(employee.firstName.trim()) ?? 0) + 1);
    return users
      .map(({ employee, telegramChatId, telegramUsername }) => {
        const [first, last, middle] = [employee.firstName, employee.lastName, employee.middleName ?? ""].map((x) => x.trim());
        return {
          id: employee.id,
          name: employeeName(employee),
          position: employee.position,
          hasTelegram: Boolean(telegramChatId),
          // По этим словам раздел узнаёт человека в списке. Одно имя — только если тёзок нет
          aliases: [
            telegramUsername ? `@${telegramUsername.replace(/^@/, "")}` : "",
            first && middle ? `${first} ${middle}` : "",
            first && last ? `${first} ${last}` : "",
            first && last ? `${last} ${first}` : "",
            count.get(first) === 1 ? first : "",
          ].filter((alias) => alias.length > 2),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, "ru"));
  }

  async list(viewer: TaskViewer, closed = false) {
    const where: Prisma.TaskWhereInput = { AND: [visibleTasks(viewer), { status: { in: closed ? ["DONE", "CANCELLED"] : OPEN_TASK_STATUSES } }] };
    const tasks = await prisma.task.findMany({
      where,
      include: taskInclude,
      orderBy: closed ? { closedAt: "desc" } : [{ dueOn: "asc" }, { id: "asc" }],
      ...(closed ? { take: CLOSED_LIMIT } : {}),
    });
    return tasks.map((task) => this.view(task, viewer));
  }

  async get(id: number, viewer: TaskViewer) {
    const task = await this.card(id, viewer);
    const events = await prisma.taskEvent.findMany({
      where: { taskId: id },
      include: { author: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: { id: "asc" },
    });
    return {
      ...this.view(task, viewer),
      events: events.map((e) => ({ id: e.id, type: e.type, text: e.text, via: e.via, createdAt: e.createdAt, author: e.author ? employeeName(e.author) : null })),
    };
  }

  /** Что ждёт именно этого человека: подтвердить, сделать просроченное, принять */
  async attention(viewer: TaskViewer) {
    return {
      count: await prisma.task.count({
        where: {
          OR: [
            { ownerId: viewer.employeeId, status: "NEW" },
            { ownerId: viewer.employeeId, status: "WORK", dueOn: { lt: dateOf(todayKey()) } },
            { authorId: viewer.employeeId, status: "CHECK" },
          ],
        },
      }),
    };
  }

  lateCount(viewer: Pick<TaskViewer, "employeeId" | "role">) {
    return prisma.task.count({ where: { AND: [visibleTasks(viewer), { status: { in: ACTIVE_TASK_STATUSES }, dueOn: { lt: dateOf(todayKey()) } }] } });
  }

  /** Без viewer — для уведомлений бота, права там проверяет получатель */
  async card(id: number, viewer?: TaskViewer): Promise<TaskCard> {
    const task = await prisma.task.findFirst({ where: { AND: [{ id }, viewer ? visibleTasks(viewer) : {}] }, include: taskInclude });
    if (!task) throw notFound("Поручение не найдено");
    return task;
  }

  private view(task: TaskCard, viewer: TaskViewer) {
    const own = isOwner(task, viewer);
    const manage = canManage(task, viewer);
    const active = ACTIVE_TASK_STATUSES.includes(task.status);
    const human = (x: TaskCard["owner"]) => (x ? { id: x.id, name: employeeName(x) } : null);
    return {
      id: task.id,
      title: task.title,
      result: task.result,
      status: task.status,
      owner: human(task.owner),
      author: human(task.author),
      dueOn: dayOf(task.dueOn),
      firstDueOn: dayOf(task.firstDueOn),
      moves: task.moves,
      isLate: isLate(task),
      isImportant: task.isImportant,
      isPrivate: task.isPrivate,
      isRegular: task.templateId !== null,
      maintenanceRequest: task.maintenanceRequest,
      closedAt: task.closedAt,
      can: {
        take: own && task.status === "NEW",
        submit: own && active,
        move: (own || manage) && active,
        approve: manage && task.status === "CHECK",
        return: manage && (task.status === "CHECK" || task.status === "DONE"),
        remind: manage && !own && active && task.ownerId !== null,
        edit: manage && task.status !== "DONE" && task.status !== "CANCELLED",
        cancel: manage && OPEN_TASK_STATUSES.includes(task.status),
      },
    };
  }

  // ───────────────────────── Создание и правка ─────────────────────────
  // remindedOn при постановке, переносе и возврате — сегодня: сообщение об этом уже напомнило о сроке
  async create(items: NewTaskInput[], viewer: TaskViewer) {
    await this.assertOwners(items.map((x) => x.ownerId));
    const today = todayKey();
    if (items.some((x) => x.dueOn < today)) throw new ValidationError("Срок не может быть в прошлом");
    const created = await prisma.$transaction(
      items.map((item) =>
        prisma.task.create({
          data: {
            title: item.title,
            result: item.result ?? null,
            ownerId: item.ownerId,
            authorId: viewer.employeeId,
            dueOn: dateOf(item.dueOn),
            firstDueOn: dateOf(item.dueOn),
            isImportant: item.isImportant,
            isPrivate: item.isPrivate,
            // Поставил себе — значит, уже взял
            status: item.ownerId === viewer.employeeId ? "WORK" : "NEW",
            remindedOn: dateOf(today),
            events: { create: { type: "CREATED", authorId: viewer.employeeId, via: viewer.via } },
          },
          select: { id: true, ownerId: true },
        })
      )
    );
    for (const task of created) if (task.ownerId !== viewer.employeeId) taskEvents.emit("toOwner", { taskId: task.id, kind: "assigned" });
    return { ids: created.map((x) => x.id) };
  }

  async update(id: number, input: UpdateTaskInput, viewer: TaskViewer) {
    const task = await this.managed(id, viewer);
    if (!OPEN_TASK_STATUSES.includes(task.status)) throw new ConflictError("Поручение уже закрыто");
    const { ownerId, ...fields } = input;
    const reassigned = ownerId !== undefined && ownerId !== task.ownerId;
    if (reassigned) await this.assertOwners([ownerId]);
    if (fields.maintenanceRequestId) {
      const request = await prisma.maintenanceRequest.findUnique({ where: { id: fields.maintenanceRequestId }, select: { id: true } });
      if (!request) throw new ValidationError(`Заявки № ${fields.maintenanceRequestId} нет`);
    }
    const changes = [
      fields.title !== undefined && fields.title !== task.title ? `было «${task.title}»` : null,
      fields.result !== undefined && fields.result !== task.result ? `готово, когда: ${fields.result ?? "не указано"}` : null,
      fields.isImportant !== undefined && fields.isImportant !== task.isImportant ? (fields.isImportant ? "результат принимает автор" : "закрывается без приёмки") : null,
      fields.isPrivate !== undefined && fields.isPrivate !== task.isPrivate ? (fields.isPrivate ? "закрытое" : "открыто для руководства") : null,
      fields.maintenanceRequestId !== undefined && fields.maintenanceRequestId !== task.maintenanceRequestId
        ? fields.maintenanceRequestId ? `связано с заявкой № ${fields.maintenanceRequestId}` : "связь с заявкой убрана"
        : null,
    ].filter((x): x is string => Boolean(x));
    if (!changes.length && !reassigned) return this.get(id, viewer);

    const events: Prisma.TaskEventUncheckedCreateWithoutTaskInput[] = [];
    if (changes.length) events.push({ type: "EDITED", authorId: viewer.employeeId, via: viewer.via, text: changes.join("; ") });
    if (reassigned) {
      const next = await prisma.employee.findUnique({ where: { id: ownerId }, select: { firstName: true, lastName: true } });
      events.push({ type: "REASSIGNED", authorId: viewer.employeeId, via: viewer.via, text: employeeName(next) });
    }
    await prisma.task.update({
      where: { id },
      data: {
        ...fields,
        ...(reassigned ? { ownerId, status: ownerId === viewer.employeeId ? "WORK" : "NEW", submittedOn: null, remindedOn: dateOf(todayKey()) } : {}),
        events: { create: events },
      },
    });
    taskEvents.emit("changed", { taskId: id });
    if (reassigned && ownerId !== viewer.employeeId) taskEvents.emit("toOwner", { taskId: id, kind: "assigned" });
    return this.get(id, viewer);
  }

  // ───────────────────────── Переходы ─────────────────────────
  async take(id: number, viewer: TaskViewer) {
    await this.owned(id, viewer);
    await this.transition(id, ["NEW"], { status: "WORK" }, { type: "TAKEN" }, viewer);
    return this.get(id, viewer);
  }

  async move(id: number, dueOn: string, reason: string, viewer: TaskViewer) {
    const task = await this.card(id, viewer);
    if (!isOwner(task, viewer) && !canManage(task, viewer)) throw new AuthorizationError("Срок переносит ответственный или автор");
    if (dueOn < todayKey()) throw new ValidationError("Новый срок не может быть в прошлом");
    if (dueOn === dayOf(task.dueOn)) throw new ValidationError("Это тот же срок");
    await this.transition(
      id,
      ACTIVE_TASK_STATUSES,
      // Исполнитель, который переносит срок, поручение уже прочитал
      { dueOn: dateOf(dueOn), moves: { increment: 1 }, remindedOn: dateOf(todayKey()), ...(isOwner(task, viewer) ? { status: "WORK" } : {}) },
      { type: "MOVED", text: `${formatDay(task.dueOn)} → ${formatDay(dueOn)}: ${reason}` },
      viewer
    );
    if (task.authorId !== viewer.employeeId) taskEvents.emit("toAuthor", { taskId: id, kind: "moved", note: reason });
    return this.get(id, viewer);
  }

  /** Важное уходит автору на приёмку, остальное закрывается сдачей */
  async submit(id: number, text: string, viewer: TaskViewer) {
    const task = await this.owned(id, viewer);
    const needsCheck = task.isImportant && task.authorId !== null && task.authorId !== viewer.employeeId;
    await this.transition(
      id,
      ACTIVE_TASK_STATUSES,
      { status: needsCheck ? "CHECK" : "DONE", submittedOn: dateOf(todayKey()), closedAt: needsCheck ? null : new Date() },
      { type: "SUBMITTED", text },
      viewer
    );
    if (needsCheck) taskEvents.emit("toAuthor", { taskId: id, kind: "submitted", note: text });
    return this.get(id, viewer);
  }

  async approve(id: number, viewer: TaskViewer) {
    await this.managed(id, viewer);
    await this.transition(id, ["CHECK"], { status: "DONE", closedAt: new Date() }, { type: "DONE" }, viewer);
    return this.get(id, viewer);
  }

  async giveBack(id: number, text: string, viewer: TaskViewer) {
    await this.managed(id, viewer);
    await this.transition(id, ["CHECK", "DONE"], { status: "WORK", closedAt: null, submittedOn: null, remindedOn: dateOf(todayKey()) }, { type: "RETURNED", text }, viewer);
    taskEvents.emit("toOwner", { taskId: id, kind: "returned", note: text });
    return this.get(id, viewer);
  }

  async cancel(id: number, text: string, viewer: TaskViewer) {
    const task = await this.managed(id, viewer);
    await this.transition(id, OPEN_TASK_STATUSES, { status: "CANCELLED", closedAt: new Date() }, { type: "CANCELLED", text }, viewer);
    if (task.ownerId !== viewer.employeeId) taskEvents.emit("toOwner", { taskId: id, kind: "cancelled", note: text });
    return this.get(id, viewer);
  }

  async comment(id: number, text: string, viewer: TaskViewer) {
    const task = await this.card(id, viewer);
    await this.log(id, "COMMENT", viewer, text);
    // Комментарий читает вторая сторона
    if (isOwner(task, viewer)) {
      if (task.authorId !== viewer.employeeId) taskEvents.emit("toAuthor", { taskId: id, kind: "comment", note: text });
    } else taskEvents.emit("toOwner", { taskId: id, kind: "comment", note: text });
    return this.get(id, viewer);
  }

  /** Проверяет, можно ли напомнить. Отправляет сообщение бот */
  async remindable(id: number, viewer: TaskViewer) {
    const task = await this.managed(id, viewer);
    if (!ACTIVE_TASK_STATUSES.includes(task.status)) throw new ConflictError("Исполнитель уже сдал это поручение");
    if (!task.owner) throw new ValidationError("Сначала выберите ответственного");
    const recent = await prisma.taskEvent.findFirst({ where: { taskId: id, type: "REMINDED", createdAt: { gt: new Date(Date.now() - 3600_000) } }, select: { id: true } });
    if (recent) throw new ConflictError("Напоминали меньше часа назад");
    return task;
  }

  log(taskId: number, type: TaskEventType, viewer: Pick<TaskViewer, "employeeId" | "via"> | null, text?: string) {
    return prisma.taskEvent.create({ data: { taskId, type, authorId: viewer?.employeeId ?? null, via: viewer?.via ?? "SYSTEM", text } });
  }

  // ───────────────────────── Регулярные ─────────────────────────
  private visibleTemplates(viewer: TaskViewer): Prisma.TaskTemplateWhereInput {
    return visibleTasks(viewer) as Prisma.TaskTemplateWhereInput;
  }

  async listTemplates(viewer: TaskViewer) {
    const templates = await prisma.taskTemplate.findMany({
      where: this.visibleTemplates(viewer),
      include: {
        owner: { select: { id: true, firstName: true, lastName: true } },
        tasks: { select: { status: true, firstDueOn: true, submittedOn: true }, orderBy: { firstDueOn: "desc" }, take: HISTORY + 21 },
      },
      orderBy: [{ isActive: "desc" }, { title: "asc" }],
    });
    return templates.map(({ tasks, owner, authorId, createdAt: _c, updatedAt: _u, ...template }) => ({
      ...template,
      owner: owner ? { id: owner.id, name: employeeName(owner) } : null,
      nextOn: template.isActive ? nextDueDay(template) : null,
      history: tasks.map((task) => markOf(task)).filter((mark) => mark !== null).slice(0, HISTORY).reverse(),
      canEdit: canManage({ authorId }, viewer),
    }));
  }

  async saveTemplate(id: number | null, input: TemplateInput, viewer: TaskViewer) {
    if (id !== null) {
      const current = await prisma.taskTemplate.findFirst({ where: { AND: [{ id }, this.visibleTemplates(viewer)] } });
      if (!current) throw notFound("Регулярное поручение не найдено");
      if (!canManage(current, viewer)) throw new AuthorizationError("Менять регулярное поручение может его автор или директор");
    }
    if (input.isActive) await this.assertOwners([input.ownerId]);
    const data = {
      ...input,
      result: input.result ?? null,
      weekday: input.rhythm === "WEEKLY" ? input.weekday : null,
      monthDay: input.rhythm === "MONTHLY" ? input.monthDay : null,
    };
    const saved = id === null
      ? await prisma.taskTemplate.create({ data: { ...data, authorId: viewer.employeeId } })
      : await prisma.taskTemplate.update({ where: { id }, data });
    await this.generateRegular();
    return { id: saved.id };
  }

  /** Ставит поручения по расписанию. Повторный запуск ничего не дублирует: на дату и шаблон — одна запись */
  async generateRegular(now = new Date()) {
    const today = todayKey(now);
    const templates = await prisma.taskTemplate.findMany({ where: { isActive: true, owner: { status: "ACTIVE", fireDate: null } } });
    let created = 0;
    for (const template of templates) {
      for (const day of dueDays(template, today)) {
        const exists = await prisma.task.findUnique({ where: { templateId_firstDueOn: { templateId: template.id, firstDueOn: dateOf(day) } }, select: { id: true } });
        if (exists) continue;
        try {
          const task = await prisma.task.create({
            data: {
              title: template.title,
              result: template.result,
              ownerId: template.ownerId,
              authorId: template.authorId,
              templateId: template.id,
              dueOn: dateOf(day),
              firstDueOn: dateOf(day),
              isImportant: template.isImportant,
              isPrivate: template.isPrivate,
              remindedOn: dateOf(today),
              events: { create: { type: "CREATED", via: "SYSTEM", text: "По расписанию" } },
            },
          });
          created++;
          taskEvents.emit("toOwner", { taskId: task.id, kind: "assigned" });
        } catch (error) {
          // Параллельный запуск успел раньше
          if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
        }
      }
    }
    return created;
  }

  // ───────────────────────── Внутреннее ─────────────────────────
  private async owned(id: number, viewer: TaskViewer) {
    const task = await this.card(id, viewer);
    if (!isOwner(task, viewer)) throw new AuthorizationError("Это может сделать только ответственный");
    return task;
  }

  private async managed(id: number, viewer: TaskViewer) {
    const task = await this.card(id, viewer);
    if (!canManage(task, viewer)) throw new AuthorizationError("Это может сделать автор поручения или директор");
    return task;
  }

  private async assertOwners(ids: number[]) {
    const unique = [...new Set(ids)];
    const found = await prisma.user.count({
      where: { employeeId: { in: unique }, role: { in: TASK_ROLES }, deletedAt: null, employee: { status: "ACTIVE", fireDate: null } },
    });
    if (found !== unique.length) throw new ValidationError("Ответственным может быть только работающий сотрудник с доступом к разделу");
  }

  /** Статус проверяется в самом запросе: второе нажатие не перезапишет чужой переход */
  private async transition(
    id: number,
    from: TaskStatus[],
    data: Prisma.TaskUpdateManyMutationInput,
    event: { type: TaskEventType; text?: string },
    viewer: TaskViewer
  ) {
    await prisma.$transaction(async (tx) => {
      const { count } = await tx.task.updateMany({ where: { id, status: { in: from } }, data });
      if (!count) throw new ConflictError("Поручение уже изменили. Обновите страницу");
      await tx.taskEvent.create({ data: { taskId: id, type: event.type, text: event.text, authorId: viewer.employeeId, via: viewer.via } });
    });
    taskEvents.emit("changed", { taskId: id });
  }
}

export const TaskService = new TaskServiceClass();
