// src/modules/meta-leads/client.ts
// Чтение лидов формы через Graph API.
import axios from "axios";
import { metaLeadsConfig } from "./config";
import type { MetaLead } from "./mapper";

const FULL_FIELDS = "id,created_time,form_id,field_data,ad_id,ad_name,campaign_name,platform,is_organic";
const BASE_FIELDS = "id,created_time,form_id,field_data";
const PAGE_LIMIT = 100;
const MAX_PAGES = 50;
/** Как часто проверять, не появились ли права на рекламные поля */
const FULL_FIELDS_RETRY_MS = 6 * 3600_000;

/** Токен просрочен или отозван: само не пройдёт */
const TOKEN_ERROR_CODE = 190;

export class MetaApiError extends Error {
  constructor(message: string, readonly code: number | null) {
    super(message);
    this.name = "MetaApiError";
  }

  get tokenRejected() {
    return this.code === TOKEN_ERROR_CODE;
  }
}

interface LeadsPage {
  data?: MetaLead[];
  paging?: { cursors?: { after?: string }; next?: string };
}

async function getPage(formId: string, fields: string, after?: string): Promise<LeadsPage> {
  try {
    const { data } = await axios.get<LeadsPage>(
      `https://graph.facebook.com/${metaLeadsConfig.graphVersion}/${formId}/leads`,
      {
        // Токен в заголовке, а не в адресе: адреса попадают в логи
        headers: { Authorization: `Bearer ${metaLeadsConfig.token}` },
        params: { fields, limit: PAGE_LIMIT, ...(after ? { after } : {}) },
        timeout: 20_000,
      }
    );
    return data;
  } catch (error) {
    // Наружу только текст ошибки Meta: в объекте axios лежит заголовок с токеном
    if (axios.isAxiosError(error)) {
      const meta = (error.response?.data as { error?: { message?: string; code?: number } } | undefined)?.error;
      throw new MetaApiError(meta?.message ?? error.code ?? "Meta не ответила", meta?.code ?? null);
    }
    throw new MetaApiError("Неизвестная ошибка запроса к Meta", null);
  }
}

/** Ошибка прав или поля: без рекламных полей заявку всё ещё можно прочитать */
function isFieldError(error: unknown): error is MetaApiError {
  if (!(error instanceof MetaApiError) || error.code === null) return false;
  return [3, 10, 100].includes(error.code) || (error.code >= 200 && error.code <= 299);
}

/** Формы, где рекламные поля недоступны: не повторяем заведомо неудачный запрос каждую минуту */
const baseFieldsUntil = new Map<string, number>();

async function getFirstPage(formId: string): Promise<{ page: LeadsPage; fields: string }> {
  if ((baseFieldsUntil.get(formId) ?? 0) > Date.now()) {
    return { page: await getPage(formId, BASE_FIELDS), fields: BASE_FIELDS };
  }
  try {
    const page = await getPage(formId, FULL_FIELDS);
    baseFieldsUntil.delete(formId);
    return { page, fields: FULL_FIELDS };
  } catch (error) {
    if (!isFieldError(error)) throw error;
    const page = await getPage(formId, BASE_FIELDS);
    baseFieldsUntil.set(formId, Date.now() + FULL_FIELDS_RETRY_MS);
    console.warn(`[meta-leads] Форма ${formId}: кампания и объявление недоступны, заявки грузятся без них. ${error.message}`);
    return { page, fields: BASE_FIELDS };
  }
}

/**
 * Все лиды формы. Порядок в документации Meta не обещан, поэтому читаем до конца.
 * Лимит запросов Meta растёт вместе с числом лидов страницы, так что опрос в него укладывается.
 */
export async function fetchFormLeads(formId: string): Promise<MetaLead[]> {
  const first = await getFirstPage(formId);
  let page = first.page;
  const leads = [...(page.data ?? [])];
  for (let count = 1; page.paging?.next && page.paging.cursors?.after; count += 1) {
    if (count >= MAX_PAGES) {
      console.warn(`[meta-leads] Форма ${formId}: больше ${MAX_PAGES * PAGE_LIMIT} лидов, остальные не прочитаны`);
      break;
    }
    page = await getPage(formId, first.fields, page.paging.cursors.after);
    leads.push(...(page.data ?? []));
  }
  return leads;
}

/** Только для тестов */
export function resetMetaClient() {
  baseFieldsUntil.clear();
}
