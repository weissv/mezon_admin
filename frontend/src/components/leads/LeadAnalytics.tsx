// src/components/leads/LeadAnalytics.tsx
// Аналитика приёма: воронка, динамика по неделям, источники и реклама, причины отказов, скорость ответа
import { useEffect, useState } from "react";
import clsx from "clsx";
import { toast } from "sonner";
import { leadsApi } from "../../lib/leads-api";
import type { LeadAnalytics as Analytics, LeadAnalyticsRow } from "../../types/lead";
import { LoadingCard } from "../ui/LoadingState";
import { formatMinutes, plural } from "./leadMeta";

const PERIODS = [30, 90, 180, 365];

const dayMonth = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" });

export function LeadAnalytics() {
  const [days, setDays] = useState(90);
  const [data, setData] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    leadsApi
      .analytics(days)
      .then(setData)
      .catch((error) => toast.error("Аналитика не загрузилась", { description: error?.message }))
      .finally(() => setLoading(false));
  }, [days]);

  if (loading && !data) return <LoadingCard message="Считаем аналитику…" height={260} />;
  if (!data) return null;

  return (
    <div className={clsx("space-y-4 transition-opacity", loading && "opacity-60")}>
      <div className="mezon-filter-chips" role="group" aria-label="Период">
        {PERIODS.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={days === value}
            className={clsx("mezon-filter-chip", days === value && "mezon-filter-chip--active")}
            onClick={() => setDays(value)}
          >
            {value === 365 ? "Год" : `${value} дней`}
          </button>
        ))}
      </div>

      <dl className="mezon-stats">
        <Stat label="Заявок (без спама)" value={data.total} />
        <Stat label="Поступили" value={data.enrolled} />
        <Stat label="Конверсия" value={`${data.conversionPercent}%`} accent />
        <Stat
          label="Первый ответ, медиана"
          value={formatMinutes(data.response.medianMinutes)}
          hint={data.response.p90Minutes !== null ? `9 из 10 — быстрее ${formatMinutes(data.response.p90Minutes)}` : undefined}
        />
        <Stat
          label="Ответили за 15 минут"
          value={data.response.within15MinPercent === null ? "—" : `${data.response.within15MinPercent}%`}
        />
      </dl>

      <Panel title="Заявки по неделям" description="Без спама. Наведите на неделю, чтобы увидеть подробности">
        <WeeklyColumns weeks={data.weekly} />
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Воронка" description="Сколько заявок дошли до каждого этапа (по истории статусов)">
          <HorizontalBars
            rows={data.funnel.map((stage) => ({ label: stage.label, value: stage.count }))}
            format={(value, max) => `${value}${max ? ` · ${Math.round((value / max) * 100)}%` : ""}`}
            relativeToFirst
          />
        </Panel>

        <Panel title="Почему отказываются" description="Причины отказа за период">
          {data.lostReasons.length ? (
            <HorizontalBars rows={data.lostReasons.map((row) => ({ label: row.reason, value: row.count }))} format={(value) => String(value)} />
          ) : (
            <p className="py-6 text-center text-[13px] text-text-tertiary">Отказов за период нет</p>
          )}
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Источники" description="Какая форма или канал приводит заявки и сколько из них поступают">
          <ConversionTable rows={data.bySource} keyHeader="Источник" />
        </Panel>
        <Panel title="Реклама (UTM)" description="Метки utm_source / utm_campaign из ссылок рекламы">
          <ConversionTable rows={data.byCampaign} keyHeader="Кампания" />
        </Panel>
      </div>
    </div>
  );
}

function Stat({ label, value, hint, accent }: { label: string; value: string | number; hint?: string; accent?: boolean }) {
  return (
    <div className={clsx("mezon-stat", accent && "mezon-stat--accent")} title={hint}>
      <dt className="mezon-stat__label">{label}</dt>
      <dd className="mezon-stat__value">{value}</dd>
      {hint ? <dd className="mezon-stat__hint">{hint}</dd> : null}
    </div>
  );
}

function Panel({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[14px] border border-border-card bg-surface-primary p-5 shadow-card">
      <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-text-primary">{title}</h3>
      {description ? <p className="mt-0.5 text-[12.5px] text-text-tertiary">{description}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** Горизонтальные полосы (одна серия): подпись слева, значение справа текстом, полоса — акцентом */
function HorizontalBars({
  rows,
  format,
  relativeToFirst = false,
}: {
  rows: Array<{ label: string; value: number }>;
  format: (value: number, base: number) => string;
  relativeToFirst?: boolean;
}) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  const base = relativeToFirst ? rows[0]?.value ?? 0 : 0;
  return (
    <ul className="space-y-2.5">
      {rows.map((row) => (
        <li key={row.label} className="group grid grid-cols-[minmax(96px,34%)_1fr_auto] items-center gap-3" title={`${row.label}: ${format(row.value, base)}`}>
          <span className="truncate text-[13px] text-text-secondary">{row.label}</span>
          <span className="relative h-3 rounded-r-[4px] bg-fill-quaternary">
            <span
              className="absolute inset-y-0 left-0 rounded-r-[4px] bg-accent transition-[width,opacity] duration-300 group-hover:opacity-80"
              style={{ width: `${(row.value / max) * 100}%`, minWidth: row.value ? 3 : 0 }}
            />
          </span>
          <span className="text-right text-[12.5px] font-medium tabular-nums text-text-primary">{format(row.value, base)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Столбцы по неделям с подсказкой при наведении и скрытой таблицей для скринридеров */
function WeeklyColumns({ weeks }: { weeks: Analytics["weekly"] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...weeks.map((week) => week.total));
  const shown = hover !== null ? weeks[hover] : null;
  const totalAll = weeks.reduce((sum, week) => sum + week.total, 0);
  const avg = weeks.length ? Math.round((totalAll / weeks.length) * 10) / 10 : 0;
  const ticks = weeks.length > 2 ? [0, Math.floor((weeks.length - 1) / 2), weeks.length - 1] : weeks.map((_, index) => index);

  if (!weeks.length) return <p className="py-6 text-center text-[13px] text-text-tertiary">Нет данных</p>;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex items-center gap-4 text-[12px] text-text-secondary">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[3px] bg-accent/35" /> Заявки
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[3px] bg-accent" /> Из них поступили
          </span>
        </div>
        <p className="text-[12.5px] tabular-nums text-text-secondary" aria-live="polite">
          {shown
            ? `Неделя с ${dayMonth.format(new Date(shown.weekStart))}: ${shown.total} ${plural(shown.total, ["заявка", "заявки", "заявок"])}, поступили ${shown.enrolled}${shown.spam ? `, спам ${shown.spam}` : ""}`
            : `Всего ${totalAll}, в среднем ${avg.toLocaleString("ru-RU")} в неделю`}
        </p>
      </div>
      <div className="relative h-[160px]" aria-hidden="true">
        {[0.5, 1].map((level) => (
          <div key={level} className="absolute inset-x-0 border-t border-dashed border-separator" style={{ bottom: `${level * 100}%` }}>
            <span className="absolute -top-[9px] right-0 bg-surface-primary pl-1.5 text-[10.5px] tabular-nums text-text-quaternary">
              {Math.round(max * level)}
            </span>
          </div>
        ))}
        <div className="absolute inset-0 flex items-end gap-[2px] border-b border-separator pr-7">
          {weeks.map((week, index) => (
            <div
              key={week.weekStart}
              className="flex h-full flex-1 cursor-default items-end"
              onMouseEnter={() => setHover(index)}
              onMouseLeave={() => setHover(null)}
            >
              <div
                className={clsx(
                  "flex w-full flex-col justify-end overflow-hidden rounded-t-[4px] bg-accent/35 transition-opacity",
                  hover !== null && hover !== index && "opacity-40"
                )}
                style={{ height: `${(week.total / max) * 100}%`, minHeight: week.total ? 3 : 0 }}
              >
                {week.enrolled > 0 && (
                  <div className="w-full bg-accent" style={{ height: `${(week.enrolled / Math.max(1, week.total)) * 100}%` }} />
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-1.5 flex justify-between pr-7 text-[11px] tabular-nums text-text-tertiary">
        {ticks.map((index) => (
          <span key={index}>{dayMonth.format(new Date(weeks[index].weekStart))}</span>
        ))}
      </div>
      <table className="sr-only">
        <caption>Заявки по неделям</caption>
        <thead>
          <tr>
            <th>Неделя</th>
            <th>Заявки</th>
            <th>Поступили</th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week.weekStart}>
              <td>{dayMonth.format(new Date(week.weekStart))}</td>
              <td>{week.total}</td>
              <td>{week.enrolled}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ConversionTable({ rows, keyHeader }: { rows: LeadAnalyticsRow[]; keyHeader: string }) {
  if (!rows.length) return <p className="py-6 text-center text-[13px] text-text-tertiary">Нет данных</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-separator text-left text-[12px] text-text-tertiary">
            <th className="py-2 pr-3 font-medium">{keyHeader}</th>
            <th className="py-2 px-2 text-right font-medium">Заявок</th>
            <th className="py-2 px-2 text-right font-medium">В работе</th>
            <th className="py-2 px-2 text-right font-medium">Отказ</th>
            <th className="py-2 px-2 text-right font-medium">Поступили</th>
            <th className="py-2 pl-2 text-right font-medium">Конверсия</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 12).map((row) => (
            <tr key={row.key} className="border-b border-separator last:border-0">
              <td className="max-w-[220px] truncate py-2 pr-3 text-text-primary" title={row.key}>{row.key}</td>
              <td className="py-2 px-2 text-right tabular-nums">{row.total}</td>
              <td className="py-2 px-2 text-right tabular-nums text-text-secondary">{row.open}</td>
              <td className="py-2 px-2 text-right tabular-nums text-text-secondary">{row.lost}</td>
              <td className="py-2 px-2 text-right tabular-nums">{row.enrolled}</td>
              <td className="py-2 pl-2 text-right font-medium tabular-nums">{row.conversionPercent}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
