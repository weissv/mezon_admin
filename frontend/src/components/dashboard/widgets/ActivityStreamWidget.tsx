// src/components/dashboard/widgets/ActivityStreamWidget.tsx
import { Activity, User, FileEdit, Trash2, Plus, Settings } from 'lucide-react';

interface ActivityEntry {
  id: string;
  action: string;
  entity: string;
  entityName: string;
  userName: string;
  timestamp: string;
}

interface ActivityStreamData {
  entries: ActivityEntry[];
}

const ACTION_ICONS: Record<string, { icon: typeof Activity; bg: string; color: string }> = {
  create:   { icon: Plus,     bg: 'var(--tint-green)', color: 'var(--color-green)' },
  update:   { icon: FileEdit, bg: 'var(--tint-blue)', color: 'var(--color-blue)' },
  delete:   { icon: Trash2,   bg: 'var(--tint-red)', color: 'var(--color-red)' },
  settings: { icon: Settings, bg: 'var(--fill-quaternary)', color: 'var(--text-tertiary)' },
};

const ACTION_LABELS: Record<string, string> = {
  create:   'создал(а)',
  update:   'изменил(а)',
  delete:   'удалил(а)',
  settings: 'изменил(а) настройки',
  login:    'вошёл(ла) в систему',
  logout:   'вышел(ла) из системы',
  export:   'выгрузил(а)',
  import:   'загрузил(а)',
  approve:  'одобрил(а)',
  reject:   'отклонил(а)',
};

const ENTITY_LABELS: Record<string, string> = {
  child: 'Ученик',
  employee: 'Сотрудник',
  group: 'Класс',
  schedule: 'Расписание',
  transaction: 'Финансы',
  invoice: 'Накладная',
  document: 'Документ',
  permissions: 'Права доступа',
  user: 'Пользователь',
  inventory: 'Склад',
  maintenance: 'Заявка',
  menu: 'Меню',
  club: 'Кружок',
  exam: 'Контрольная',
  procurement: 'Закупка',
};

export default function ActivityStreamWidget({ data }: { data: ActivityStreamData | undefined }) {
  if (!data) return null;

  const entries = data.entries ?? [];

  return (
    <div className="flex flex-col h-full">
      {entries.length === 0 ? (
        <div className="p-4 text-center text-text-tertiary text-[12px] my-auto">
          Лента активности пуста
        </div>
      ) : (
        entries.map(entry => {
          const cfg = ACTION_ICONS[entry.action] ?? ACTION_ICONS.update;
          const Icon = cfg.icon;
          return (
            <div
              key={entry.id}
              className="flex items-center gap-3 py-2.5 border-b border-separator last:border-b-0 text-[12px]"
            >
              <div
                className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                style={{ background: cfg.bg }}
              >
                <Icon className="h-3.5 w-3.5" style={{ color: cfg.color }} />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-medium text-text-primary truncate leading-tight">
                  <span className="font-semibold">{entry.userName}</span>{' '}
                  <span className="text-text-tertiary">{ACTION_LABELS[entry.action] ?? entry.action}</span>{' '}
                  <span className="font-semibold text-text-primary">{entry.entityName}</span>
                </p>
                <p className="text-[11.5px] text-text-tertiary truncate mt-0.5 leading-tight">
                  {ENTITY_LABELS[entry.entity?.toLowerCase()] ?? entry.entity}
                </p>
              </div>
              <span className="text-[11.5px] text-text-tertiary tabular-nums whitespace-nowrap shrink-0">
                {new Date(entry.timestamp).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
          );
        })
      )}
    </div>
  );
}
