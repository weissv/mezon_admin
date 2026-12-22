// src/modules/meta-leads/mapper.ts
// Лид Meta → заявка ERP. Чистые функции без сети и базы.
import type { PublicLeadInput } from "../../schemas/lead.schema";
import { CLASS_ANSWER_LABEL, type IntakeExtras } from "../../services/LeadService";
import { normalizePhone } from "../../utils/phone";

export const META_LEAD_SOURCE = "Реклама Meta";

export interface MetaLead {
  id: string;
  created_time: string;
  form_id?: string;
  ad_id?: string;
  ad_name?: string;
  campaign_name?: string;
  platform?: string;
  is_organic?: boolean;
  field_data?: Array<{ name: string; values?: string[] }>;
}

const CONTACT_FIELDS = new Set(["full_name", "first_name", "last_name", "phone_number", "email"]);
const PLATFORMS: Record<string, string> = { fb: "facebook", ig: "instagram" };

/** Meta отдаёт вопросы и варианты с подчёркиваниями: «в_какой_класс…», «1–4_класс» */
const humanize = (text: string) => text.replace(/_/g, " ").replace(/\s+/g, " ").trim();

function questionLabel(name: string): string {
  const text = humanize(name).replace(/[?:]+$/, "");
  if (/класс/i.test(text)) return CLASS_ANSWER_LABEL;
  if (/переход/i.test(text)) return "Переход";
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const cut = (text: string | undefined | null, max: number) => (text ? text.slice(0, max) : null);

/** Postgres не принимает нулевой символ в тексте, а имя и ответы вводит посторонний человек */
const clean = (text: string) => text.replace(/\u0000/g, "").trim();

export function mapMetaLead(lead: MetaLead): { input: PublicLeadInput; extras: IntakeExtras } {
  const fields = (lead.field_data ?? []).map((field) => ({
    name: field.name,
    values: (field.values ?? []).map(clean).filter(Boolean),
  }));
  const value = (name: string) => fields.find((field) => field.name === name)?.values[0] ?? "";

  const name = value("full_name") || [value("first_name"), value("last_name")].filter(Boolean).join(" ");
  const rawPhone = value("phone_number");
  const phone = normalizePhone(rawPhone);

  const answers = fields
    .filter((field) => !CONTACT_FIELDS.has(field.name) && field.values.length)
    .map((field) => `${questionLabel(field.name)}: ${field.values.map(humanize).join(", ")}`);
  if (value("email")) answers.push(`Email: ${value("email")}`);
  // Заявку с кривым номером не теряем: пусть сотрудник увидит её и решит сам
  if (!phone) answers.unshift("⚠️ Проверьте номер телефона");

  const submittedAt = new Date(lead.created_time);

  return {
    input: {
      externalId: `meta-${lead.id}`,
      parentName: name.length >= 2 ? name.slice(0, 100) : "Имя не указано",
      phone: phone ?? (rawPhone ? rawPhone.slice(0, 60) : "нет номера"),
      childName: null,
      // В форме диапазон («1–4 класс»), а не точный класс: угадывать не будем
      grade: null,
      source: META_LEAD_SOURCE,
      utm: {
        source: "meta",
        medium: lead.platform ? PLATFORMS[lead.platform] ?? cut(lead.platform, 200) : null,
        campaign: cut(lead.campaign_name, 200),
        content: cut(lead.ad_name ?? lead.ad_id, 200),
        term: null,
      },
      // Без согласия с политикой Meta форму не отправляет
      consent: true,
    },
    extras: {
      channel: "META",
      submittedAt: Number.isNaN(submittedAt.getTime()) ? undefined : submittedAt,
      formAnswers: answers.length ? answers.join(" · ").slice(0, 1000) : null,
    },
  };
}
