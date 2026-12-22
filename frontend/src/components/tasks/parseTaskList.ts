// Разбор списка поручений без ИИ: заголовки-сроки, нумерация, «Контроль:», @упоминания и имена
export type DueKey = "today" | "tomorrow" | "week" | "month" | "quarter";
export interface ParsedTask {
  title: string;
  result: string;
  due: DueKey | null;
  owners: number[];
  everyone: boolean;
}

const HEADINGS: [RegExp, DueKey][] = [
  [/^сегодня$/i, "today"],
  [/^завтра$/i, "tomorrow"],
  [/^до конца недели$/i, "week"],
  [/^до конца месяца$/i, "month"],
  [/^до конца четверти$/i, "quarter"],
];

/** Слово целиком: «@anna» не находится в «@annabel», «Анна» — в «Жоанна» */
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const mentions = (text: string, alias: string) => new RegExp(`(?<![\\p{L}\\p{N}_@])${escape(alias)}(?![\\p{L}\\p{N}_])`, "iu").test(text);
/** Имя ответственного и «ВСЕ» в конце пункта уходят в поле «Ответственный» */
const dropTail = (text: string, names: string[]) =>
  names.reduce((rest, name) => rest.replace(new RegExp(`(^|[\\s.,;(])${escape(name)}[\\s).]*$`, "u"), ""), text).replace(/[\s.,:;(]+$/, "").trim();

export function parseTaskList(text: string, people: { id: number; aliases: string[] }[]): ParsedTask[] {
  const items: { raw: string; due: DueKey | null }[] = [];
  let due: DueKey | null = null;
  let open = false;

  for (const source of text.split("\n")) {
    const line = source.replace(/\u00a0/g, " ").trim();
    if (!line) continue;
    const heading = HEADINGS.find(([pattern]) => pattern.test(line.replace(/[:.]$/, "")));
    if (heading) {
      due = heading[1];
      open = false;
      continue;
    }
    const item = line.match(/^(?:\d{1,2}[.)](?!\d)|[•·\-–—*])\s*(.+)$/);
    if (item) {
      items.push({ raw: item[1], due });
      open = true;
    } else if (open) {
      items[items.length - 1].raw += ` ${line}`;
    }
  }

  return items.map(({ raw, due: itemDue }) => {
    const body = raw.replace(/@\w+/g, "").replace(/\s+/g, " ").trim();
    const control = body.match(/^(.*?)[\s.]*Контроль:\s*(.+)$/);
    const owners = people.filter((p) => p.aliases.some((alias) => mentions(raw, alias)));
    // Длинные имена раньше коротких: иначе от «Анна Климова» останется «Климова»
    const names = ["ВСЕ", ...owners.flatMap((p) => p.aliases).sort((a, b) => b.length - a.length)];
    return {
      title: dropTail(control ? control[1] : body, names),
      result: control ? dropTail(control[2], names) : "",
      due: itemDue,
      owners: owners.map((p) => p.id),
      everyone: /(^|[\s.?!(])ВСЕ[.\s)]*$/.test(raw.trim()),
    };
  });
}
