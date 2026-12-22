// src/components/applicants/VacancyList.tsx
// Вакансии строками, как в журнале: всё видно без прокрутки, публикация на сайт — переключателем
import clsx from "clsx";
import { toast } from "sonner";
import { ExternalLink, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/EmptyState";
import { applicantError, applicantsApi } from "../../lib/applicants-api";
import type { Vacancy } from "../../types/applicant";
import { shortPersonName } from "../leads/leadMeta";

const SITE_JOBS_URL = "https://mezon.uz/jobs.html";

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
  /** Одно нажатие — и на сайте. Без текста сначала открываем форму: пустую вакансию не публикуем */
  const publish = (vacancy: Vacancy) => {
    if (!vacancy.isPublic && !vacancy.publicText) {
      toast("Сначала добавьте текст для сайта");
      return onEdit({ ...vacancy, isPublic: true });
    }
    void run(() => applicantsApi.updateVacancy(vacancy.id, { isPublic: !vacancy.isPublic }), vacancy.isPublic ? "Уберётся с сайта в течение минуты" : "Появится на сайте в течение минуты");
  };
  const toggleOpen = (vacancy: Vacancy) => {
    const open = vacancy.status === "OPEN";
    const site = vacancy.isPublic ? (open ? " и уберётся с сайта" : " и вернётся на сайт") : "";
    void run(() => applicantsApi.updateVacancy(vacancy.id, { status: open ? "CLOSED" : "OPEN" }), `${open ? "Вакансия закрыта" : "Вакансия снова открыта"}${site}`);
  };

  if (!vacancies.length) {
    return <EmptyState title="Вакансий пока нет" description="Откройте вакансию, чтобы собирать под неё соискателей." action={{ label: "Новая вакансия", icon: Plus, onClick: onCreate }} className="py-10" />;
  }

  const row = (vacancy: Vacancy) => {
    const open = vacancy.status === "OPEN";
    const filled = vacancy.counts.hired >= vacancy.headcount;
    const terms = [vacancy.salaryText, vacancy.scheduleText].filter(Boolean).join(" · ");
    return (
      <div key={vacancy.id} className={clsx("apv-row", !open && "apv-row--closed")} role="row">
        <div className="apv-c-title" role="cell">
          <button type="button" className="apv-title" onClick={() => onEdit(vacancy)}>{vacancy.title}</button>
          {vacancy.isPrivate && <span className="apv-lock"><Lock className="h-3 w-3" /> видит только директор</span>}
          <p className="apv-terms">{terms || "Оплата и график не указаны"}</p>
        </div>
        <div className="apv-c-site" role="cell">
          {vacancy.isPrivate ? (
            <span className="text-text-tertiary">Не публикуется</span>
          ) : !open ? (
            <span className="text-text-tertiary">Снята</span>
          ) : (
            <>
              <button type="button" role="switch" aria-checked={vacancy.isPublic} aria-label={`Показывать на сайте: ${vacancy.title}`} className={clsx("apv-switch", vacancy.isPublic && "apv-switch--on")} onClick={() => publish(vacancy)}><i /></button>
              {vacancy.isPublic ? (
                <a href={`${SITE_JOBS_URL}#vacancy-${vacancy.id}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">На сайте <ExternalLink className="h-3 w-3" /></a>
              ) : (
                <span className="text-text-secondary">Не на сайте</span>
              )}
            </>
          )}
        </div>
        <div className="apv-c-people" role="cell">
          {vacancy.counts.total ? (
            <button type="button" className="font-medium text-accent hover:underline" onClick={() => onShowApplicants(vacancy)}>{vacancy.counts.open} в работе <span className="font-normal text-text-secondary">из {vacancy.counts.total}</span></button>
          ) : (
            <span className="text-text-tertiary">Никого</span>
          )}
        </div>
        <div className={clsx("apv-c-hired tabular-nums", filled && "font-medium text-[var(--text-success)]")} role="cell">{vacancy.counts.hired} из {vacancy.headcount}{filled && " · набрали"}</div>
        <div className="apv-c-owner" role="cell">{vacancy.responsible ? shortPersonName(vacancy.responsible) : <span className="text-text-tertiary">Не назначен</span>}</div>
        <div className="apv-c-actions" role="cell">
          <Button size="sm" variant="ghost" onClick={() => toggleOpen(vacancy)}>{open ? "Закрыть" : "Открыть"}</Button>
          <button type="button" className="mezon-icon-btn" aria-label={`Изменить вакансию ${vacancy.title}`} title="Изменить" onClick={() => onEdit(vacancy)}><Pencil className="h-4 w-4" /></button>
          {!vacancy.counts.total && (
            <button type="button" className="mezon-icon-btn" aria-label={`Удалить вакансию ${vacancy.title}`} title="Удалить" onClick={() => window.confirm(`Удалить вакансию «${vacancy.title}»?`) && void run(() => applicantsApi.removeVacancy(vacancy.id), "Вакансия удалена")}><Trash2 className="h-4 w-4" /></button>
          )}
        </div>
      </div>
    );
  };

  // Сначала те, где есть люди: с ними сейчас работают
  const byWork = (a: Vacancy, b: Vacancy) => b.counts.open - a.counts.open || a.title.localeCompare(b.title, "ru");
  const opened = vacancies.filter((v) => v.status === "OPEN").sort(byWork);
  const closed = vacancies.filter((v) => v.status !== "OPEN").sort(byWork);

  return (
    <div className="space-y-3">
      <div className="apv-wrap">
        <div className="apv" role="table" aria-label="Открытые вакансии">
          <div className="apv-head" role="row">
            {["Вакансия", "Сайт", "Соискатели", "Приняли", "Ответственный"].map((title) => <span key={title} role="columnheader">{title}</span>)}
            <span aria-hidden="true" />
          </div>
          {opened.map(row)}
          {!opened.length && <p className="px-4 py-8 text-center text-text-secondary">Открытых вакансий нет</p>}
        </div>
      </div>
      {closed.length > 0 && (
        <details className="apv-closed">
          <summary>Закрытые вакансии ({closed.length})</summary>
          <div className="apv-wrap mt-2"><div className="apv" role="table" aria-label="Закрытые вакансии">{closed.map(row)}</div></div>
        </details>
      )}
    </div>
  );
}
