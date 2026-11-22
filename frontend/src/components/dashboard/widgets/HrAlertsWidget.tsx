// src/components/dashboard/widgets/HrAlertsWidget.tsx
import { UserCheck, Calendar, FileText, AlertTriangle } from 'lucide-react';

interface HrAlert {
  type: 'medical' | 'contract' | 'document';
  employeeName: string;
  detail: string;
  dueDate: string;
  overdue: boolean;
}

interface HrAlertsData {
  alerts: HrAlert[];
  medicalExpiring: number;
  contractsExpiring: number;
}

const ALERT_CONFIG: Record<string, { icon: typeof UserCheck; badgeCls: string; label: string }> = {
  medical:  { icon: UserCheck, badgeCls: 'bento-badge--red',   label: 'Мед. осмотр' },
  contract: { icon: FileText,  badgeCls: 'bento-badge--amber', label: 'Договор' },
  document: { icon: Calendar,  badgeCls: 'bento-badge--blue',  label: 'Документ' },
};

export default function HrAlertsWidget({ data }: { data: HrAlertsData | undefined }) {
  if (!data) return null;

  const alerts = data.alerts ?? [];

  return (
    <div className="flex flex-col gap-3 h-full">
      {/* 2 count cells */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="p-3 rounded-xl border border-separator">
          <p className="font-[family-name:var(--font-brand)] text-[24px] font-medium tracking-[-0.04em] text-[var(--text-danger)] leading-none tabular-nums">
            {data.medicalExpiring ?? 0}
          </p>
          <p className="text-[12.5px] text-text-secondary mt-1.5">
            Мед. осмотры
          </p>
        </div>

        <div className="p-3 rounded-xl border border-separator">
          <p className="font-[family-name:var(--font-brand)] text-[24px] font-medium tracking-[-0.04em] text-[var(--text-warning)] leading-none tabular-nums">
            {data.contractsExpiring ?? 0}
          </p>
          <p className="text-[12.5px] text-text-secondary mt-1.5">
            Договоры
          </p>
        </div>
      </div>

      {/* Alerts list */}
      <div className="flex flex-col flex-1">
        {alerts.length === 0 ? (
          <div className="p-4 text-center text-text-tertiary text-[12px] my-auto">
            Кадровых предупреждений нет
          </div>
        ) : (
          alerts.map((alert, i) => {
            const cfg = ALERT_CONFIG[alert.type] ?? ALERT_CONFIG.document;
            const Icon = cfg.icon;
            return (
              <div
                key={i}
                className="flex items-center gap-3 py-2.5 border-b border-separator last:border-b-0 text-[13px]"
              >
                <div className="w-7 h-7 rounded-lg bg-fill-quaternary dark:bg-slate-700/60 flex items-center justify-center shrink-0">
                  <Icon className="h-3.5 w-3.5 text-text-secondary" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-text-primary truncate leading-tight">{alert.employeeName}</p>
                  <p className="text-[11px] text-text-tertiary truncate mt-0.5 leading-tight">{alert.detail}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className={`text-[11px] tabular-nums ${alert.overdue ? 'text-[var(--text-danger)] font-semibold' : 'text-text-tertiary'}`}>
                    {new Date(alert.dueDate).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}
                  </span>
                  {alert.overdue && <AlertTriangle className="h-3.5 w-3.5 text-macos-red shrink-0" />}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
