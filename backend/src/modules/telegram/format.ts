// src/modules/telegram/format.ts
// Безопасное форматирование сообщений (parse_mode: HTML)

/** Экранирует пользовательский ввод для HTML-разметки Telegram */
export function esc(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export const b = (value: unknown) => `<b>${esc(value)}</b>`;
export const i = (value: unknown) => `<i>${esc(value)}</i>`;
export const code = (value: unknown) => `<code>${esc(value)}</code>`;

/** Собирает строки, пропуская пустые (null/false/undefined) */
export function lines(...parts: Array<string | null | undefined | false>): string {
  return parts.filter((part) => part !== null && part !== undefined && part !== false).join("\n");
}

/** Обрезает текст до лимита Telegram (4096) с запасом */
export function clip(text: string, max = 3900): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** «Иванов И.» */
export function shortName(employee?: { firstName: string; lastName: string } | null): string {
  if (!employee) return "";
  const initial = employee.firstName ? ` ${employee.firstName[0]}.` : "";
  return `${employee.lastName}${initial}`.trim();
}

export function fullName(employee?: { firstName: string; lastName: string } | null): string {
  if (!employee) return "";
  return [employee.firstName, employee.lastName].filter(Boolean).join(" ");
}
