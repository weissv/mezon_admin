import { beforeEach, describe, expect, it, vi } from "vitest";
import { installLeadMocks } from "../../test/prismaLeadMocks";
import { canManage, visibleTasks } from "../../services/TaskService";
import { dateOf } from "../../services/taskRules";
import { buildTaskDigest, remindTasks } from "./handlers/tasks";
import { setTelegramApi } from "./notifier";
import { moveDays, renderTask } from "./templates/tasks";

const now = new Date("2026-12-23T13:00:00Z"); // 18:00 по Ташкенту, среда
const human = (id: number) => ({ id, firstName: "Пётр", lastName: `П${id}`, user: { id: id * 10, telegramChatId: `c${id}` } });
const task = (patch: any = {}): any => ({
  id: 7, title: "Проверить <зал>", result: null, status: "WORK", ownerId: 2, owner: human(2), authorId: 1, author: human(1),
  dueOn: dateOf("2026-12-23"), firstDueOn: dateOf("2026-12-23"), moves: 0, isImportant: false, isPrivate: false, maintenanceRequest: null, ...patch,
});
const actions = (message: any) => message.keyboard.inline_keyboard.flat().map((x: any) => x.callback_data).filter(Boolean);

describe("поручения: доступ", () => {
  const where = (role: any) => JSON.stringify(visibleTasks({ role, employeeId: 5 }));
  it("закрытое видит директор, но не разработчик и не завуч", () => {
    expect(where("DIRECTOR")).toBe("{}");
    for (const role of ["DEVELOPER", "DEPUTY"]) expect(where(role)).toContain('{"isPrivate":false}');
  });
  it("остальные видят только свои", () => {
    for (const role of ["ADMIN", "ACCOUNTANT", "ZAVHOZ"]) expect(where(role)).toBe('{"OR":[{"ownerId":5},{"authorId":5}]}');
  });
  it("управляет автор или директор", () => {
    expect(canManage({ authorId: 5 }, { role: "ZAVHOZ", employeeId: 5 })).toBe(true);
    expect(canManage({ authorId: 1 }, { role: "DIRECTOR", employeeId: 5 })).toBe(true);
    expect(canManage({ authorId: 1 }, { role: "DEPUTY", employeeId: 5 })).toBe(false);
  });
});

describe("поручения в боте: карточка", () => {
  it("экранирует ввод и показывает каждому свои кнопки", () => {
    expect(renderTask(task(), "owner", { today: "2026-12-23" }).text).toContain("Проверить &lt;зал&gt;");
    expect(actions(renderTask(task({ status: "NEW" }), "owner"))).toEqual(["tk:take:7", "tk:late:7"]);
    expect(actions(renderTask(task(), "owner"))).toEqual(["tk:sub:7", "tk:late:7"]);
    expect(actions(renderTask(task(), "author"))).toEqual([]);
    expect(actions(renderTask(task({ status: "CHECK" }), "author"))).toEqual(["tk:ok:7", "tk:back:7"]);
    expect(actions(renderTask(task({ status: "CHECK" }), "owner"))).toEqual([]);
  });
  it("дни переноса — после срока и без воскресений", () => {
    expect(moveDays(task({ dueOn: dateOf("2026-12-26") }), "2026-12-23")).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(moveDays(task({ dueOn: dateOf("2026-12-01") }), "2026-12-23")[0]).toBe("2026-12-24");
  });
});

describe("поручения в боте: фоновые сообщения", () => {
  let p: any;
  let sent: Array<[string, string]>;
  beforeEach(() => {
    p = installLeadMocks();
    p.task = { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn(), count: vi.fn() };
    p.taskEvent = { findFirst: vi.fn().mockResolvedValue(null), findMany: vi.fn().mockResolvedValue([]) };
    p.telegramMessageRef.create.mockResolvedValue({});
    p.user.findMany.mockResolvedValue([{ id: 20, role: "ZAVHOZ", telegramChatId: "c2", telegramPrefs: null }]);
    sent = [];
    setTelegramApi({ sendMessage: vi.fn(async (chat: string, text: string) => (sent.push([chat, text]), { message_id: sent.length })) } as any);
  });

  it("напоминает исполнителю в день срока и запоминает это", async () => {
    p.task.findMany.mockResolvedValue([task()]);
    p.task.findFirst.mockResolvedValue(task());
    expect(await remindTasks(now)).toBe(1);
    expect(sent[0][0]).toBe("c2");
    expect(sent[0][1]).toContain("Срок сегодня. Успеваете?");
    expect(p.task.update).toHaveBeenCalledWith({ where: { id: 7 }, data: { remindedOn: dateOf("2026-12-23") } });
  });

  it("итог дня: каждое поручение в одном разделе, перенос отделён от просрочки", async () => {
    p.task.findMany
      .mockResolvedValueOnce([
        task({ id: 1, title: "Старое", dueOn: dateOf("2026-12-20") }),
        task({ id: 2, title: "Сегодняшнее" }),
        task({ id: 3, title: "Перенесённое", dueOn: dateOf("2026-12-28") }),
        task({ id: 4, title: "Новое", status: "NEW", dueOn: dateOf("2026-12-29") }),
        task({ id: 5, title: "Сданное", status: "CHECK", dueOn: dateOf("2026-12-20") }),
        task({ id: 6, title: "Спокойное", dueOn: dateOf("2026-12-30") }),
      ])
      .mockResolvedValueOnce([task({ id: 8, title: "Готовое", status: "DONE" })]);
    p.taskEvent.findMany.mockResolvedValue([{ taskId: 3, authorId: 2 }, { taskId: 6, authorId: 1 }]);
    const digest = (await buildTaskDigest(1, now))!;
    const sections = digest.text.split("\n\n").slice(1).map((part) => [part.split("\n")[0].replace(/<[^>]+>/g, ""), ...(part.match(/П-\d+/g) ?? [])]);
    expect(sections).toEqual([
      ["📥 Ждут вашей приёмки (1)", "П-5"],
      ["🔴 Просрочено (1)", "П-1"],
      ["🟠 Срок сегодня, ещё не сдано (1)", "П-2"],
      ["⏳ Предупредили и перенесли (1)", "П-3"],
      ["⚪️ Не подтвердили (1)", "П-4"],
      ["✅ Закрыто сегодня (1)", "П-8"],
    ]);
    expect(actions(digest)).toEqual(["tk:card:5"]);
  });

  it("если сообщать нечего, итог не приходит", async () => {
    p.task.findMany.mockResolvedValue([]);
    expect(await buildTaskDigest(1, now)).toBeNull();
  });
});
