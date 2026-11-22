// src/components/dashboard/widgets/NotificationsFeedWidget.tsx
import { Bell, Info, AlertTriangle, CheckCircle, XCircle } from 'lucide-react';

interface Notification {
  id: string;
  title: string;
  body?: string;
  type: string;
  read: boolean;
  createdAt: string;
}

interface NotificationsFeedData {
  notifications: Notification[];
  unreadCount: number;
}

const TYPE_CFG: Record<string, { icon: typeof Bell; bg: string; color: string }> = {
  info:    { icon: Info,          bg: 'var(--tint-blue)', color: 'var(--color-blue)' },
  warning: { icon: AlertTriangle, bg: 'var(--tint-orange)', color: 'var(--color-orange)' },
  success: { icon: CheckCircle,   bg: 'var(--tint-green)', color: 'var(--color-green)' },
  error:   { icon: XCircle,       bg: 'var(--tint-red)', color: 'var(--color-red)' },
  default: { icon: Bell,          bg: 'var(--fill-quaternary)', color: 'var(--text-tertiary)' },
};

export default function NotificationsFeedWidget({ data }: { data: NotificationsFeedData | undefined }) {
  if (!data) return null;

  const notifications = data.notifications ?? [];

  return (
    <div className="flex flex-col gap-1 h-full">
      {(data.unreadCount ?? 0) > 0 && (
        <div className="inline-flex items-center gap-1.5 px-2 h-6 rounded-md bg-accent-tint text-accent text-[12px] font-medium self-start">
          <Bell className="h-3 w-3" />
          <span>{data.unreadCount} непрочитанных</span>
        </div>
      )}

      {notifications.length === 0 ? (
        <div className="p-4 text-center text-text-tertiary text-[12px] my-auto">
          Новых уведомлений нет
        </div>
      ) : (
        notifications.map(n => {
          const cfg = TYPE_CFG[n.type] ?? TYPE_CFG.default;
          const Icon = cfg.icon;
          return (
            <div
              key={n.id}
              className="flex items-center gap-3 py-2.5 border-b border-separator last:border-b-0 text-[13px]"
            >
              <div
                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                style={{ background: cfg.bg }}
              >
                <Icon className="h-3.5 w-3.5" style={{ color: cfg.color }} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  {!n.read && <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />}
                  <p className={`truncate leading-tight text-text-primary ${!n.read ? 'font-semibold' : 'font-medium text-text-secondary'}`}>
                    {n.title}
                  </p>
                </div>
                {n.body && (
                  <p className="text-[11px] text-text-tertiary truncate mt-0.5 leading-tight">
                    {n.body}
                  </p>
                )}
              </div>
              <span className="text-[11px] text-text-tertiary tabular-nums whitespace-nowrap shrink-0">
                {new Date(n.createdAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
          );
        })
      )}
    </div>
  );
}
