// src/components/dashboard/DashboardOverview.tsx
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ChevronRight, Clock3, LayoutGrid, Zap } from 'lucide-react';
import type { DashboardOverview as OverviewData } from '../../types/dashboard';
import clsx from 'clsx';

interface DashboardOverviewProps {
  overview: OverviewData;
}

const generatedAtFormatter = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

const toneStyles: Record<string, { bar: string; text: string }> = {
  primary: { bar: 'bg-accent', text: 'text-accent' },
  accent: { bar: 'bg-accent', text: 'text-accent' },
  success: { bar: 'bg-macos-green', text: 'text-[var(--text-success)]' },
  warning: { bar: 'bg-macos-orange', text: 'text-[var(--text-warning)]' },
  danger: { bar: 'bg-macos-red', text: 'text-[var(--text-danger)]' },
  neutral: { bar: 'bg-text-quaternary', text: 'text-text-secondary' },
};

export default function DashboardOverview({ overview }: DashboardOverviewProps) {
  const navigate = useNavigate();

  if (!overview.metrics.length && !overview.alerts.length) return null;

  const activeAlerts = overview.alerts.filter(a => a.value > 0);

  const summaryItems = [
    { id: 'widgets', label: 'Виджетов', value: overview.visibleWidgetCount, icon: LayoutGrid },
    { id: 'actions', label: 'Действий', value: overview.quickActionCount, icon: Zap },
    {
      id: 'updated',
      label: 'Обновлено',
      value: generatedAtFormatter.format(new Date(overview.generatedAt)),
      icon: Clock3,
    },
  ];

  return (
    <div className="flex flex-col gap-3">
      {overview.metrics.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3">
          {overview.metrics.map(metric => {
            const style = toneStyles[metric.tone] ?? toneStyles.neutral;
            return (
              <div
                key={metric.id}
                className="relative overflow-hidden rounded-[14px] border border-border-card bg-surface-primary px-4 py-3.5 shadow-card"
              >
                <span className={clsx('absolute left-0 top-3.5 bottom-3.5 w-[3px] rounded-r', style.bar)} aria-hidden="true" />
                <p className="text-[13px] font-medium text-text-secondary truncate">{metric.label}</p>
                <p className="mt-1 text-[28px] font-semibold tracking-[-0.03em] leading-none tabular-nums text-text-primary">
                  {typeof metric.value === 'number'
                    ? metric.value.toLocaleString('ru-RU')
                    : metric.value}
                </p>
                {metric.hint && (
                  <p className={clsx('mt-2 text-[12px] font-medium truncate', style.text)}>
                    {metric.hint}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {activeAlerts.length > 0 ? (
            activeAlerts.map(alert => {
              const isDanger = alert.tone === 'danger';
              return (
                <button
                  key={alert.id}
                  className={clsx(
                    'inline-flex items-center gap-2 h-8 pl-2.5 pr-2 rounded-lg text-[13px] font-medium border transition-colors cursor-pointer',
                    isDanger
                      ? 'bg-tint-red border-macos-red/20 text-[var(--text-danger)] hover:bg-macos-red/15'
                      : 'bg-tint-orange border-macos-orange/25 text-[var(--text-warning)] hover:bg-macos-orange/15'
                  )}
                  onClick={() => navigate(alert.path)}
                  title={`Перейти: ${alert.label}`}
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{alert.label}</span>
                  <span className="min-w-[20px] px-1.5 h-5 inline-flex items-center justify-center rounded-md bg-surface-primary/80 text-[12px] font-semibold tabular-nums">{alert.value}</span>
                  <ChevronRight className="h-3.5 w-3.5 opacity-60 shrink-0" />
                </button>
              );
            })
          ) : (
            <div className="inline-flex items-center gap-2 h-8 px-3 rounded-lg text-[13px] font-medium bg-tint-green text-[var(--text-success)]">
              <span className="w-2 h-2 rounded-full bg-macos-green" />
              <span>Критичных сигналов нет</span>
            </div>
          )}
        </div>

        <div className="hidden sm:flex items-center gap-4 text-[12px] text-text-tertiary">
          {summaryItems.map(item => {
            const Icon = item.icon;
            return (
              <span key={item.id} className="inline-flex items-center gap-1.5 shrink-0">
                <Icon className="h-3.5 w-3.5" />
                <span className="font-medium text-text-secondary tabular-nums">{item.value}</span>
                <span>{item.label}</span>
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}
