// src/modules/meta-leads/config.ts
// Настройки загрузки заявок из форм Meta. Читаются лениво, как у Telegram-бота.

function rawFormIds(): string[] {
  return (process.env.META_LEAD_FORM_IDS || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

const isFormId = (id: string) => /^\d+$/.test(id);

export const metaLeadsConfig = {
  get token() {
    return process.env.META_LEADS_ACCESS_TOKEN?.trim() || "";
  },
  /** Только цифровые ID: значение попадает в адрес запроса */
  get formIds() {
    return Array.from(new Set(rawFormIds().filter(isFormId)));
  },
  /** Опечатки в списке форм: о них предупреждаем при запуске */
  get invalidFormIds() {
    return rawFormIds().filter((id) => !isFormId(id));
  },
  get graphVersion() {
    const version = process.env.META_GRAPH_VERSION?.trim() || "";
    return /^v\d+\.\d+$/.test(version) ? version : "v25.0";
  },
  get pollMs() {
    const seconds = Number(process.env.META_LEADS_POLL_SECONDS);
    return Math.max(30, Number.isFinite(seconds) && seconds > 0 ? seconds : 60) * 1000;
  },
  get enabled() {
    return Boolean(this.token && this.formIds.length);
  },
};
