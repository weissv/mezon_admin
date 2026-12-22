// src/components/applicants/AnalyticsView.tsx
// Сводка по подбору: где теряем людей, сколько встреч срывается, какие источники работают
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { LoadingCard } from "../ui/LoadingState";
import { EmptyState } from "../ui/EmptyState";
import { applicantError, applicantsApi } from "../../lib/applicants-api";
import type { ApplicantAnalytics, Vacancy } from "../../types/applicant";
import { plural } from "../leads/leadMeta";
import { noShowInsight, percent } from "./analyticsMeta";

const PERIODS = [["30", "30 дней"], ["90", "3 месяца"], ["365", "Год"], ["", "Всё время"]] as const;
/** Меньше этого доли случайны: показываем числа, но предупреждаем */
const ENOUGH = 20;

function Bars({ rows, max, caption }: { rows: Array<{ label: string; value: number; hint?: string }>; max: number; caption: string }) {
  return (
    <ul className="apa-bars" aria-label={caption}>
      {rows.map((row) => (
        <li key={row.label} title={`${row.label}: ${row.value}${row.hint ? ` (${row.hint})` : ""}`}>
          <span className="apa-bars__label">{row.label}</span>
          <span className="apa-bars__track"><i style={{ width: `${max ? (row.value / max) * 100 : 0}%` }} /></span>
          <span className="apa-bars__value">{row.value}{row.hint && <small>{row.hint}</small>}</span>
        </li>
      ))}
    </ul>
  );
}

export function AnalyticsView({ vacancies, refreshKey }: { vacancies: Vacancy[]; refreshKey: number }) {
  const [days, setDays] = useState("90");
  const [vacancyId, setVacancyId] = useState("");
  const [data, setData] = useState<ApplicantAnalytics | null>(null);

  useEffect(() => {
    let stale = false;
    applicantsApi
      .analytics(days ? Number(days) : undefined, vacancyId ? Number(vacancyId) : undefined)
      .then((next) => !stale && setData(next))
      .catch((error) => !stale && toast.error("Не удалось загрузить сводку", { description: applicantError(error) }));
    return () => {
      stale = true;
    };
  }, [days, vacancyId, refreshKey]);

  const filters = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="mezon-filter-chips" role="radiogroup" aria-label="Период">
        {PERIODS.map(([value, label]) => (
          <button key={value} type="button" role="radio" aria-checked={days === value} className={`mezon-filter-chip${days === value ? " mezon-filter-chip--active" : ""}`} style={{ paddingInline: 12 }} onClick={() => setDays(value)}>{label}</button>
        ))}
      </div>
      <select className="mezon-field !w-auto max-w-full sm:ml-auto" value={vacancyId} onChange={(e) => setVacancyId(e.target.value)} aria-label="Вакансия">
        <option value="">Все вакансии</option>
        {vacancies.map((v) => <option key={v.id} value={v.id}>{v.title}</option>)}
      </select>
    </div>
  );
  if (!data) return <div className="space-y-4">{filters}<LoadingCard message="Считаем…" height={280} /></div>;
  if (!data.total && !data.meetings.held && !data.meetings.noShow) return <div className="space-y-4">{filters}<EmptyState title="За этот период никого не было" description="Выберите период побольше." className="py-10" /></div>;

  const { funnel, meetings } = data;
  const finished = meetings.held + meetings.noShow;
  const insight = noShowInsight(meetings);
  const steps = [
    { label: "Обратились", value: data.total },
    { label: "Позвали на встречу", value: funnel.invited },
    { label: "Пришли", value: funnel.came },
    { label: "Прошли пробный этап", value: funnel.tried },
    { label: "Приняты", value: funnel.hired },
  ];

  return (
    <div className="space-y-4">
      {filters}
      {data.total < ENOUGH && <p className="text-[13px] text-text-secondary">Пока {data.total} {plural(data.total, ["человек", "человека", "человек"])}: на таких числах проценты случайны, выводы делать рано.</p>}
      <div className="grid gap-4 xl:grid-cols-2">
        <section className="mezon-card space-y-3">
          <h2 className="apa-title">Где теряем людей</h2>
          <Bars caption="Воронка подбора" max={data.total} rows={steps.map((step, index) => ({ ...step, hint: index && data.total ? percent(step.value, data.total) : undefined }))} />
          <p className="apa-note">Доля от всех обратившихся. Пробный этап нужен не по каждой вакансии.</p>
        </section>
        <section className="mezon-card space-y-3">
          <h2 className="apa-title">Срываются ли встречи</h2>
          {finished ? (
            <>
              <p className="flex items-baseline gap-2"><b className="apa-hero">{percent(meetings.noShow, finished)}</b><span className="text-[13.5px] text-text-secondary">не пришли: {meetings.noShow} из {finished}</span></p>
              {insight && <p className="text-[13.5px] text-primary">{insight}</p>}
            </>
          ) : <p className="text-[13.5px] text-text-secondary">Прошедших встреч с итогом пока нет.</p>}
          <p className="apa-note">{[meetings.moved && `Перенесли: ${meetings.moved}`, meetings.cancelled && `отменились: ${meetings.cancelled}`, meetings.noResult && `без итога: ${meetings.noResult}, в расчёт не вошли`].filter(Boolean).join(" · ")}</p>
        </section>
        <section className="mezon-card space-y-3">
          <h2 className="apa-title">Откуда приходят</h2>
          <Table head={["Источник", "Обратились", "Пришли", "Приняты"]} rows={data.sources.map((x) => [x.label, x.total, x.came, x.hired])} />
        </section>
        <section className="mezon-card space-y-3">
          <h2 className="apa-title">По вакансиям</h2>
          <Table head={["Вакансия", "Обратились", "В работе", "Пришли", "Приняты"]} rows={data.vacancies.map((x) => [x.label, x.total, x.open, x.came, x.hired])} />
        </section>
        {data.rejectReasons.length > 0 && (
          <section className="mezon-card space-y-3">
            <h2 className="apa-title">Почему отказываем мы</h2>
            <Bars caption="Причины отказа" max={data.rejectReasons[0].count} rows={data.rejectReasons.map((x) => ({ label: x.label, value: x.count }))} />
          </section>
        )}
        {data.declineReasons.length > 0 && (
          <section className="mezon-card space-y-3">
            <h2 className="apa-title">Почему отказываются от нас</h2>
            <Bars caption="Причины отказа соискателей" max={data.declineReasons[0].count} rows={data.declineReasons.map((x) => ({ label: x.label, value: x.count }))} />
          </section>
        )}
      </div>
    </div>
  );
}

function Table({ head, rows }: { head: string[]; rows: Array<Array<string | number>> }) {
  return (
    <div className="overflow-x-auto">
      <table className="apa-table">
        <thead><tr>{head.map((x) => <th key={x} scope="col">{x}</th>)}</tr></thead>
        <tbody>{rows.map(([label, ...cells]) => <tr key={label}><th scope="row">{label}</th>{cells.map((x, i) => <td key={head[i + 1]}>{x}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
