// src/components/applicants/RelatedList.tsx
// Прошлые обращения человека с тем же номером
import type { RelatedApplicant } from "../../types/applicant";
import { formatDateTime } from "../leads/leadMeta";
import { STAGE_META } from "./applicantMeta";

export function RelatedList({ items, onOpen }: { items: RelatedApplicant[]; onOpen: (id: number) => void }) {
  return (
    <ul className="space-y-1.5">
      {items.map((item) => (
        <li key={item.id} className="text-[13px]">
          <button type="button" className="text-left text-accent hover:underline" onClick={() => onOpen(item.id)}>
            {item.fullName} · {item.vacancy?.title ?? "без вакансии"} · {STAGE_META[item.stage].label.toLowerCase()}
            {item.closeReason ? ` (${item.closeReason})` : ""} · {formatDateTime(item.createdAt)}
          </button>
          {item.doNotInvite && (
            <p className="font-medium text-[var(--text-danger)]">Не приглашать: {item.doNotInviteReason}</p>
          )}
        </li>
      ))}
    </ul>
  );
}
