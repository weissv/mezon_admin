// src/components/applicants/analyticsMeta.ts
import type { ApplicantAnalytics } from "../../types/applicant";

export const percent = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "—");

/** Помогает ли подтверждение: сравниваем, только если в обеих группах хватает встреч */
export function noShowInsight({ confirmed, unconfirmed }: ApplicantAnalytics["meetings"]): string | null {
  const yes = confirmed.held + confirmed.noShow;
  const no = unconfirmed.held + unconfirmed.noShow;
  if (yes < 5 || no < 5) return null;
  return `Кто подтвердил встречу, не пришёл в ${percent(confirmed.noShow, yes)} случаев, кто не подтвердил — в ${percent(unconfirmed.noShow, no)}.`;
}
