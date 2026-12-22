// src/modules/meta-leads/poller.ts
// Раз в минуту забирает новые лиды форм Meta и передаёт их в LeadService.
// Опрос вместо вебхука: не нужен публичный адрес, а после простоя сервера
// пропущенные заявки загружаются сами.
import { prisma } from "../../prisma";
import { LEAD_ROLES, LeadService } from "../../services/LeadService";
import { telegramConfig } from "../telegram/config";
import { esc } from "../telegram/format";
import { notify } from "../telegram/notifier";
import { MetaApiError, fetchFormLeads } from "./client";
import { metaLeadsConfig } from "./config";
import { mapMetaLead, type MetaLead } from "./mapper";

/** Молчаливая поломка опаснее всего: реклама тратит деньги, а заявок «нет» */
export const ALERT_AFTER_FAILURES = 4;
const MAX_BACKOFF_MS = 15 * 60_000;
/** О заявках старше суток (первый запуск, долгий простой) — одно общее сообщение, а не карточка на каждую */
export const STALE_AFTER_MS = 24 * 3600_000;

export interface SyncResult {
  imported: number;
  /** Из них оставлены больше суток назад */
  stale: number;
  errors: string[];
  /** Не прочиталась ни одна форма: дело в токене или связи, а не в отдельной заявке */
  outage: boolean;
  tokenRejected: boolean;
}

let timer: ReturnType<typeof setTimeout> | null = null;
let failures = 0;
let outages = 0;
let alerted = false;

/** Текст ошибки уходит в логи и Telegram, а Prisma вписывает в него данные заявки: оставляем только код */
function describeError(error: unknown): string {
  if (error instanceof MetaApiError) return error.message;
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code === "string") return `ошибка ${code}`;
  return error instanceof Error ? error.name : "неизвестная ошибка";
}

async function importLead(formId: string, lead: MetaLead): Promise<{ stale: boolean }> {
  const { input, extras } = mapMetaLead(lead);
  const stale = Boolean(extras.submittedAt && Date.now() - extras.submittedAt.getTime() > STALE_AFTER_MS);
  const { lead: saved } = await LeadService.intake(input, { ...extras, quiet: stale });
  // Отметка после заявки: если упадём между ними, повтор отсеется по externalId
  await prisma.metaLeadImport.upsert({
    where: { metaLeadId: lead.id },
    create: { metaLeadId: lead.id, formId, leadId: saved.id },
    update: {},
  });
  return { stale };
}

async function onlyNew(leads: MetaLead[]): Promise<MetaLead[]> {
  if (!leads.length) return [];
  const rows = await prisma.metaLeadImport.findMany({
    where: { metaLeadId: { in: leads.map((lead) => lead.id) } },
    select: { metaLeadId: true },
  });
  const known = new Set(rows.map((row) => row.metaLeadId));
  return leads
    .filter((lead) => !known.has(lead.id))
    .sort((a, b) => Date.parse(a.created_time) - Date.parse(b.created_time));
}

/** Один проход по всем формам. Сбой одной формы или заявки не задерживает остальные. */
export async function syncMetaLeads(): Promise<SyncResult> {
  const result: SyncResult = { imported: 0, stale: 0, errors: [], outage: false, tokenRejected: false };
  const { formIds } = metaLeadsConfig;
  let failedForms = 0;

  for (const formId of formIds) {
    try {
      for (const lead of await onlyNew(await fetchFormLeads(formId))) {
        try {
          const { stale } = await importLead(formId, lead);
          result.imported += 1;
          if (stale) result.stale += 1;
        } catch (error) {
          result.errors.push(`лид ${lead.id}: ${describeError(error)}`);
        }
      }
    } catch (error) {
      failedForms += 1;
      if (error instanceof MetaApiError && error.tokenRejected) result.tokenRejected = true;
      result.errors.push(`форма ${formId}: ${describeError(error)}`);
    }
  }

  result.outage = failedForms > 0 && failedForms === formIds.length;
  return result;
}

/** Проход с учётом сбоев подряд. Возвращает паузу до следующего. */
export async function runMetaLeadsOnce(): Promise<number> {
  const result = await syncMetaLeads();
  if (result.imported) console.log(`[meta-leads] Загружено заявок: ${result.imported}`);
  if (result.stale) {
    await send(
      `📥 <b>Из рекламы Meta загружены прежние заявки: ${result.stale}</b>\n\nИх оставили больше суток назад, поэтому отдельных уведомлений не будет. Они в ERP со статусом «Новая»: проверьте, кому уже ответили.`
    );
  }

  if (!result.errors.length) {
    if (alerted) await send("✅ <b>Заявки из рекламы Meta снова загружаются</b>");
    failures = 0;
    outages = 0;
    alerted = false;
    return metaLeadsConfig.pollMs;
  }

  failures += 1;
  outages = result.outage ? outages + 1 : 0;
  const details = result.errors.join("; ");
  console.error(`[meta-leads] Сбой загрузки (${failures} подряд): ${details.slice(0, 1000)}`);
  if (!alerted && (failures >= ALERT_AFTER_FAILURES || result.tokenRejected)) {
    const title = result.outage ? "Заявки из рекламы Meta не загружаются" : "Часть заявок из рекламы Meta не загружается";
    // Отмечаем только доставленное: сразу после запуска бот ещё может быть не готов
    alerted =
      (await send(`⚠️ <b>${title}</b>\n\nПока это не исправят, проверяйте заявки в Leads Center.\n\n${esc(details.slice(0, 500))}`)) > 0;
  }
  return Math.min(MAX_BACKOFF_MS, metaLeadsConfig.pollMs * 2 ** Math.min(outages, 5));
}

async function send(text: string): Promise<number> {
  try {
    return await notify({ category: "leads", roles: LEAD_ROLES, extraChatIds: telegramConfig.leadsChatIds, message: { text } });
  } catch {
    console.error("[meta-leads] Не удалось отправить уведомление в Telegram");
    return 0;
  }
}

function schedule(delay: number) {
  timer = setTimeout(async () => {
    let next = metaLeadsConfig.pollMs;
    try {
      next = await runMetaLeadsOnce();
    } catch (error) {
      console.error(`[meta-leads] Проход прерван: ${describeError(error)}`);
    }
    if (timer) schedule(next); // null — остановили во время прохода
  }, delay);
  timer.unref();
}

export function startMetaLeads() {
  if (timer) return;
  const { enabled, formIds, invalidFormIds, pollMs } = metaLeadsConfig;
  if (invalidFormIds.length) {
    console.warn(`[meta-leads] META_LEAD_FORM_IDS: пропущены значения, не похожие на ID формы (${invalidFormIds.length})`);
  }
  if (!enabled) {
    console.log("ℹ️ Заявки из Meta отключены (нужны META_LEADS_ACCESS_TOKEN и META_LEAD_FORM_IDS)");
    return;
  }
  console.log(`📣 Заявки из Meta: форм ${formIds.length}, опрос раз в ${pollMs / 1000} с`);
  schedule(10_000);
}

export function stopMetaLeads() {
  if (timer) clearTimeout(timer);
  timer = null;
}

/** Только для тестов */
export function resetMetaPoller() {
  failures = 0;
  outages = 0;
  alerted = false;
}
