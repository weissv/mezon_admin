// src/components/ui/EmptyState.tsx
import React from 'react';
import { LucideIcon, Inbox, Search, FileQuestion, AlertCircle, Plus } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button } from './button';

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: {
    label: string;
    onClick: () => void;
    icon?: LucideIcon;
  };
  className?: string;
  size?: 'sm' | 'md' | 'lg';
  tone?: 'default' | 'danger';
}

const sizeClasses = {
  sm: {
    container: 'py-8 px-4',
    icon: 'w-6 h-6',
    iconWrapper: 'w-14 h-14',
    title: 'text-[14.5px]',
    description: 'text-[13px]',
  },
  md: {
    container: 'py-12 px-6',
    icon: 'w-7 h-7',
    iconWrapper: 'w-16 h-16',
    title: 'text-[15px]',
    description: 'text-[13px]',
  },
  lg: {
    container: 'py-16 px-8',
    icon: 'w-8 h-8',
    iconWrapper: 'w-20 h-20',
    title: 'text-[17px]',
    description: 'text-[14px]',
  },
};

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className,
  size = 'md',
  tone = 'default',
}: EmptyStateProps) {
  const sizes = sizeClasses[size];
  const ActionIcon = action?.icon || Plus;

  return (
    <div className={cn('text-center', sizes.container, className)}>
      <div className={cn('mezon-empty__mark', tone === 'danger' && 'mezon-empty__mark--danger', sizes.iconWrapper)}>
        <Icon className={cn('mezon-empty__icon', sizes.icon)} strokeWidth={1.6} />
      </div>
      <h3 className={cn('font-semibold text-primary mb-1 tracking-[-0.01em]', sizes.title)}>
        {title}
      </h3>
      {description && (
        <p className={cn('text-secondary mb-5 max-w-sm mx-auto leading-relaxed', sizes.description)}>
          {description}
        </p>
      )}
      {action && (
        <Button onClick={action.onClick} size="sm">
          <ActionIcon className="w-4 h-4" />
          {action.label}
        </Button>
      )}
    </div>
  );
}

/* ── Presets ── */
interface PresetEmptyStateProps {
  onAction?: () => void;
  className?: string;
}

export function NoDataState({ onAction, className }: PresetEmptyStateProps) {
  return (
    <EmptyState
      icon={Inbox}
      title="Нет данных"
      description="Данные ещё не добавлены в систему"
      action={onAction ? { label: 'Добавить', onClick: onAction } : undefined}
      className={className}
    />
  );
}

export function NoSearchResultsState({ className }: { className?: string }) {
  return (
    <EmptyState
      icon={Search}
      title="Ничего не найдено"
      description="Измените запрос или сбросьте фильтры."
      className={className}
    />
  );
}

export function NotFoundState({ onAction, className }: PresetEmptyStateProps) {
  return (
    <EmptyState
      icon={FileQuestion}
      title="Страница не найдена"
      description="Запрашиваемая страница не существует или была удалена"
      action={onAction ? { label: 'На главную', onClick: onAction } : undefined}
      className={className}
    />
  );
}

export function ErrorState({
  message,
  onRetry,
  className,
}: {
  message?: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <EmptyState
      icon={AlertCircle}
      tone="danger"
      title="Не удалось загрузить"
      description={message || 'Проверьте подключение и попробуйте ещё раз.'}
      action={onRetry ? { label: 'Повторить', onClick: onRetry } : undefined}
      className={className}
    />
  );
}

/* ── List empty state ── */
export function EmptyListState({
  title = 'Список пуст',
  description,
  onAction,
  actionLabel = 'Добавить',
  className,
}: {
  title?: string;
  description?: string;
  onAction?: () => void;
  actionLabel?: string;
  className?: string;
}) {
  return (
    <EmptyState
      icon={Inbox}
      title={title}
      description={description}
      action={onAction ? { label: actionLabel, onClick: onAction } : undefined}
      size="sm"
      className={className}
    />
  );
}
