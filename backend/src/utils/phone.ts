// src/utils/phone.ts
// Нормализация и форматирование телефонных номеров (основной формат — Узбекистан, +998)

/**
 * Приводит номер к виду "+998XXXXXXXXX" (или "+<код><номер>" для других стран).
 * Возвращает null, если номер нельзя распознать.
 */
export function normalizePhone(input: unknown): string | null {
  if (typeof input !== "string" && typeof input !== "number") return null;
  const digits = String(input).replace(/\D/g, "");

  // Местный формат без кода страны: 90 123 45 67
  if (digits.length === 9) return `+998${digits}`;

  // Узбекистан: 998 + 9 цифр
  if (digits.startsWith("998")) {
    return digits.length === 12 ? `+${digits}` : null;
  }

  // Международные номера (E.164: до 15 цифр)
  if (digits.length >= 10 && digits.length <= 15) return `+${digits}`;

  return null;
}

/** "+998901234567" → "+998 90 123-45-67" (остальные номера — без изменений) */
export function formatPhone(phone: string): string {
  const m = /^\+998(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(phone);
  if (!m) return phone;
  return `+998 ${m[1]} ${m[2]}-${m[3]}-${m[4]}`;
}

/** Только цифры — для ссылок wa.me / поиска */
export function phoneDigits(phone: string): string {
  return phone.replace(/\D/g, "");
}
