import { describe, expect, it } from "vitest";
import type { Task } from "../../types/task";
import { parseTaskList } from "./parseTaskList";
import { dueFromHeading, groupTasks, rhythmText } from "./taskMeta";

const people = [
  { id: 1, aliases: ["@anna", "Анна Климова", "Анна"] },
  { id: 2, aliases: ["@timur", "Тимур"] },
];

describe("разбор списка поручений", () => {
  it("читает заголовки, номера, критерий и ответственных", () => {
    const items = parseTaskList("ПЛАН — среда\n\nСЕГОДНЯ\n1. Замены уроков. Контроль: все закрыты? @anna\nДО КОНЦА НЕДЕЛИ:\n2) Компьютеры:\n— варианты (Тимур)\n• Дежурства. Контроль: график разослан? ВСЕ.", people);
    expect(items.map((x) => [x.title, x.result, x.due, x.owners, x.everyone])).toEqual([
      ["Замены уроков", "все закрыты?", "today", [1], false],
      ["Компьютеры", "", "week", [], false],
      ["варианты", "", "week", [2], false],
      ["Дежурства", "график разослан?", "week", [], true],
    ]);
  });
  it("убирает ответственного из конца текста, но не из середины", () => {
    const [a, b] = parseTaskList("1. Спортзал. Контроль: замер записан? Анна Климова.\n2. Передать Анна ключи от зала", people);
    expect([a.title, a.result, b.title]).toEqual(["Спортзал", "замер записан?", "Передать Анна ключи от зала"]);
  });
  it("узнаёт только целые слова", () => {
    expect(parseTaskList("1. Спросить @annabel", people)[0].owners).toEqual([]);
    expect(parseTaskList("1. Передать Жоанна", people)[0].owners).toEqual([]);
    expect(parseTaskList("1. Отчёт (Анна) @timur", people)[0].owners).toEqual([1, 2]);
  });
  it("дату в начале строки не принимает за номер пункта", () => {
    expect(parseTaskList("1. Подготовить зал\n12.01 приедут гости", people).map((x) => x.title)).toEqual(["Подготовить зал 12.01 приедут гости"]);
  });
});

describe("сроки", () => {
  it("заголовок превращается в дату, конец четверти выбирает автор", () => {
    expect(dueFromHeading("tomorrow", "2026-12-31")).toBe("2027-01-01");
    expect(dueFromHeading("week", "2026-12-23")).toBe("2026-12-25");
    expect(dueFromHeading("week", "2026-12-26")).toBe("2026-12-27");
    expect(dueFromHeading("month", "2027-02-03")).toBe("2027-02-28");
    expect(dueFromHeading("quarter", "2026-12-23")).toBe("");
  });
  it("каждое поручение попадает ровно в одну группу", () => {
    const tasks = ["2026-12-20", "2026-12-20", "2026-12-23", "2026-12-27", "2026-12-28"].map((dueOn, i) => ({ id: i, dueOn, isLate: i === 0 }) as Task);
    expect(groupTasks(tasks, "2026-12-23").map((g) => [g.id, g.rows.map((t) => t.id)])).toEqual([["late", [0]], ["today", [1, 2]], ["week", [3]], ["later", [4]]]);
  });
  it("описывает расписание", () => expect(rhythmText({ rhythm: "WEEKLY", weekday: 3, monthDay: null, leadDays: 2 })).toBe("Каждую среду, ставится за 2 дн."));
});
