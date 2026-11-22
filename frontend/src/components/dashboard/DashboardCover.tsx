// src/components/dashboard/DashboardCover.tsx
// Фирменная «обложка» дашборда: приветствие, сводка одной фразой, сигналы и ключевые показатели
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowUpRight, CheckCircle2 } from 'lucide-react';
import clsx from 'clsx';
import type { DashboardOverview } from '../../types/dashboard';

interface DashboardCoverProps {
  greeting: string;
  overview?: DashboardOverview | null;
}

const dateFormatter = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
const timeFormatter = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });

const toneDot: Record<string, string> = {
  primary: 'bg-[#E7B9D6]',
  success: 'bg-[#9FD9BC]',
  warning: 'bg-[#F2C98A]',
  danger: 'bg-[#F4A79F]',
};

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function buildSummary(overview?: DashboardOverview | null) {
  const alerts = overview?.alerts.filter((a) => a.value > 0) ?? [];
  if (!overview) return 'Загружаем сводку по школе…';
  if (alerts.length === 0) return 'Критичных сигналов нет — можно спокойно заниматься плановыми делами.';
  const labels = alerts.map((a) => a.label.toLowerCase());
  const list = labels.length > 1 ? `${labels.slice(0, -1).join(', ')} и ${labels[labels.length - 1]}` : labels[0];
  return `Сегодня требуют внимания: ${list}.`;
}

export default function DashboardCover({ greeting, overview }: DashboardCoverProps) {
  const navigate = useNavigate();
  const now = new Date();
  const activeAlerts = overview?.alerts.filter((a) => a.value > 0) ?? [];
  const metrics = overview?.metrics ?? [];

  return (
    <section className="mezon-cover" aria-label="Сводка дня">
      <span className="mezon-cover__motif" aria-hidden="true">//</span>

      <div className="mezon-cover__head">
        <p className="mezon-cover__date">{capitalize(dateFormatter.format(now))}</p>
        <h1 className="mezon-cover__title">{greeting}</h1>
        <p className="mezon-cover__summary">{buildSummary(overview)}</p>

        <div className="mezon-cover__signals">
          {activeAlerts.length > 0 ? (
            activeAlerts.map((alert) => (
              <button
                key={alert.id}
                type="button"
                className={clsx('mezon-cover__signal', alert.tone === 'danger' && 'mezon-cover__signal--danger')}
                onClick={() => navigate(alert.path)}
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                {alert.label}
                <span className="mezon-cover__signal-count">{alert.value}</span>
                <ArrowUpRight className="h-3.5 w-3.5 opacity-70" />
              </button>
            ))
          ) : overview ? (
            <span className="mezon-cover__signal mezon-cover__signal--calm">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Всё в порядке
            </span>
          ) : null}
        </div>
      </div>

      {metrics.length > 0 && (
        <dl className="mezon-cover__metrics">
          {metrics.map((metric) => (
            <div key={metric.id} className="mezon-cover__metric">
              <dt>{metric.label}</dt>
              <dd className="mezon-cover__value">
                {typeof metric.value === 'number' ? metric.value.toLocaleString('ru-RU') : metric.value}
              </dd>
              {metric.hint && (
                <dd className="mezon-cover__hint">
                  <span className={clsx('mezon-cover__dot', toneDot[metric.tone] ?? toneDot.primary)} />
                  {metric.hint}
                </dd>
              )}
            </div>
          ))}
        </dl>
      )}

      {overview?.generatedAt && (
        <p className="mezon-cover__stamp">
          Обновлено в {timeFormatter.format(new Date(overview.generatedAt))}
        </p>
      )}
    </section>
  );
}
