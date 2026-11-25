// src/modules/telegram/handlers/reports.ts
// Отчёт по приёму: /stats в любой момент и автоматически по понедельникам
import type { Telegraf } from "telegraf";
import { LEAD_ROLES, LeadService } from "../../../services/LeadService";
import { erpLink } from "../config";
import { b, esc, lines } from "../format";
import type { OutgoingMessage } from "../notifier";
import { requireStaff } from "../context";

function minutesLabel(minutes: number | null) {
  if (minutes === null) return "—";
  if (minutes < 60) return `${minutes} мин`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} ч ${minutes % 60} мин` : `${Math.round(hours / 24)} дн`;
}

/** Текст отчёта по приёму за N дней */
export async function buildLeadsReport(days = 7): Promise<OutgoingMessage> {
  const [analytics, stats] = await Promise.all([LeadService.analytics(days), LeadService.stats()]);

  const topSources = analytics.bySource
    .slice(0, 4)
    .map((row) => `  • ${esc(row.key)}: ${row.total}${row.enrolled ? ` → поступили ${row.enrolled}` : ""}`);
  const topCampaigns = analytics.byCampaign
    .filter((row) => row.key !== "Без рекламной метки")
    .slice(0, 3)
    .map((row) => `  • ${esc(row.key)}: ${row.total}`);
  const topLost = analytics.lostReasons.slice(0, 3).map((row) => `  • ${esc(row.reason)}: ${row.count}`);
  const funnel = analytics.funnel.map((stage) => `${esc(stage.label)} ${stage.count}`).join(" → ");

  const url = erpLink("/leads?view=analytics");
  return {
    text: lines(
      `📊 <b>Приём учеников: последние ${days} дн.</b>`,
      "",
      `Заявок: ${b(analytics.total)}${analytics.spam ? ` (+${analytics.spam} спам)` : ""} · поступили: ${b(analytics.enrolled)} · конверсия ${b(`${analytics.conversionPercent}%`)}`,
      analytics.repeats ? `Повторных обращений: ${analytics.repeats}` : null,
      `Воронка: ${funnel}`,
      "",
      `⚡ Первый ответ: медиана ${b(minutesLabel(analytics.response.medianMinutes))}` +
        (analytics.response.within15MinPercent !== null ? `, за 15 мин — ${analytics.response.within15MinPercent}%` : ""),
      topSources.length ? `\n📍 <b>Источники</b>\n${topSources.join("\n")}` : null,
      topCampaigns.length ? `\n🏷 <b>Реклама</b>\n${topCampaigns.join("\n")}` : null,
      topLost.length ? `\n❌ <b>Почему отказываются</b>\n${topLost.join("\n")}` : null,
      "",
      `Сейчас: в работе ${b(stats.open)}, ждут ответственного ${b(stats.unassignedNew)}, просрочено ${b(stats.overdue)}`
    ),
    keyboard: url ? { inline_keyboard: [[{ text: "Аналитика в ERP", url }]] } : undefined,
  };
}

export function registerReportHandlers(bot: Telegraf) {
  bot.command("stats", async (ctx) => {
    const staff = await requireStaff(ctx, LEAD_ROLES);
    if (!staff) return;
    const arg = Number(ctx.payload?.trim());
    const days = Number.isInteger(arg) && arg >= 1 && arg <= 365 ? arg : 7;
    const report = await buildLeadsReport(days);
    await ctx.reply(report.text, { parse_mode: "HTML", reply_markup: report.keyboard });
  });
}
