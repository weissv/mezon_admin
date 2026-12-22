// src/components/applicants/VacancyList.tsx
import { toast } from "sonner";
import { Globe, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/EmptyState";
import { applicantError, applicantsApi } from "../../lib/applicants-api";
import type { Vacancy } from "../../types/applicant";
import { shortPersonName } from "../leads/leadMeta";
import { PersonChip } from "../leads/LeadParts";
import { TRIAL_LABELS } from "./applicantMeta";

interface Props {
  vacancies: Vacancy[];
  onCreate: () => void;
  onEdit: (vacancy: Vacancy) => void;
  onShowApplicants: (vacancy: Vacancy) => void;
  onChanged: () => void;
}

export function VacancyList({ vacancies, onCreate, onEdit, onShowApplicants, onChanged }: Props) {
  const run = async (action: () => Promise<unknown>, message: string) => {
    try {
      await action();
      toast.success(message);
      onChanged();
    } catch (error) {
      toast.error("Не сохранено", { description: applicantError(error) });
    }
  };
  if (!vacancies.length) {
    return <EmptyState title="Вакансий пока нет" description="Откройте вакансию, чтобы собирать под неё соискателей." action={{ label: "Новая вакансия", icon: Plus, onClick: onCreate }} className="py-10" />;
  }
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {vacancies.map((vacancy) => {
        const open = vacancy.status === "OPEN";
        const filled = vacancy.counts.hired >= vacancy.headcount;
        return (
          <article key={vacancy.id} className="mezon-card flex flex-col gap-3" style={open ? undefined : { opacity: 0.7 }}>
            <div className="flex items-start justify-between gap-2">
              <h3 className="flex min-w-0 items-center gap-1.5 text-[15px] font-semibold text-primary">
                {vacancy.isPrivate && <Lock className="h-3.5 w-3.5 shrink-0 text-text-tertiary" aria-label="Закрытая вакансия" />}
                <span className="break-words">{vacancy.title}</span>
              </h3>
              <Badge variant={!open ? "neutral" : filled ? "success" : "default"}>{!open ? "Закрыта" : filled ? "Набрали" : "Ищем"}</Badge>
            </div>
            <dl className="grid grid-cols-3 gap-2 text-[12px] text-text-tertiary">
              <div><dt>Приняли</dt><dd className="text-[15px] font-semibold tabular-nums text-primary">{vacancy.counts.hired} из {vacancy.headcount}</dd></div>
              <div><dt>В работе</dt><dd className="text-[15px] font-semibold tabular-nums text-primary">{vacancy.counts.open}</dd></div>
              <div><dt>Всего</dt><dd className="text-[15px] font-semibold tabular-nums text-primary">{vacancy.counts.total}</dd></div>
            </dl>
            <p className="text-[12.5px] text-text-secondary">{vacancy.trialFormat === "NONE" ? "Без пробного этапа" : `Проверка в деле: ${TRIAL_LABELS[vacancy.trialFormat].toLowerCase()}`}</p>
            {vacancy.isPublic && open && <p className="inline-flex items-center gap-1.5 text-[12.5px] text-[var(--text-success)]"><Globe className="h-3.5 w-3.5" /> Показана на сайте</p>}
            {vacancy.notes && <p className="line-clamp-3 whitespace-pre-wrap text-[12.5px] text-text-secondary">{vacancy.notes}</p>}
            <PersonChip size="sm" name={vacancy.responsible ? shortPersonName(vacancy.responsible) : null} />
            <div className="mt-auto flex items-center gap-1 border-t border-separator pt-3">
              <Button size="sm" variant="outline" disabled={!vacancy.counts.total} onClick={() => onShowApplicants(vacancy)}>Соискатели</Button>
              <Button size="sm" variant="ghost" onClick={() => run(() => applicantsApi.updateVacancy(vacancy.id, { status: open ? "CLOSED" : "OPEN" }), open ? "Вакансия закрыта" : "Вакансия снова открыта")}>{open ? "Закрыть" : "Открыть снова"}</Button>
              <button type="button" className="mezon-icon-btn ml-auto" aria-label={`Изменить вакансию ${vacancy.title}`} title="Изменить" onClick={() => onEdit(vacancy)}><Pencil className="h-4 w-4" /></button>
              {!vacancy.counts.total && (
                <button type="button" className="mezon-icon-btn" aria-label={`Удалить вакансию ${vacancy.title}`} title="Удалить" onClick={() => window.confirm(`Удалить вакансию «${vacancy.title}»?`) && void run(() => applicantsApi.removeVacancy(vacancy.id), "Вакансия удалена")}><Trash2 className="h-4 w-4" /></button>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
