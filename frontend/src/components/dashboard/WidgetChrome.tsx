// src/components/dashboard/WidgetChrome.tsx
import { ReactNode } from 'react';
import { ChevronDown, ChevronUp, RefreshCw, ExternalLink, AlertCircle } from 'lucide-react';
import clsx from 'clsx';

interface WidgetChromeProps {
  title: string;
  category?: string;
  isLoading?: boolean;
  error?: string;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  onRefresh?: () => void;
  deepLink?: string;
  isEditMode?: boolean;
  children: ReactNode;
}

export default function WidgetChrome({
  title,
  category,
  isLoading,
  error,
  isCollapsed,
  onToggleCollapse,
  onRefresh,
  deepLink,
  isEditMode,
  children,
}: WidgetChromeProps) {

  return (
    <div
      className={clsx(
        "group relative flex flex-col h-full rounded-[14px] overflow-hidden",
        "bg-surface-primary border border-border-card shadow-card",
        "transition-[border-color,box-shadow] duration-150",
        isEditMode && "ring-2 ring-accent/40 ring-offset-2 ring-offset-bg-canvas border-dashed"
      )}
      data-cat={category}
    >
      {/* Header — draggable handle */}
      <div
        className={clsx(
          "widget-drag-handle flex items-center justify-between gap-3 px-5 h-12 select-none shrink-0",
          isEditMode && "cursor-grab active:cursor-grabbing bg-bg-inset"
        )}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <h3 className="text-[14px] font-semibold text-text-primary tracking-[-0.01em] truncate">{title}</h3>
          {isLoading && (
            <RefreshCw className="h-3 w-3 text-macos-blue animate-spin shrink-0" />
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onRefresh && !isLoading && (
            <button
              onClick={(e) => { e.stopPropagation(); onRefresh(); }}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-fill-tertiary transition-colors cursor-pointer"
              title="Обновить"
              aria-label="Обновить"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          )}
          {deepLink && (
            <a
              href={deepLink}
              onClick={(e) => e.stopPropagation()}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-text-tertiary hover:text-accent hover:bg-fill-tertiary transition-colors cursor-pointer"
              title="Открыть модуль"
              aria-label="Открыть модуль"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
          {onToggleCollapse && (
            <button
              onClick={(e) => { e.stopPropagation(); onToggleCollapse(); }}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-fill-tertiary transition-colors cursor-pointer"
              title={isCollapsed ? 'Развернуть' : 'Свернуть'}
              aria-label={isCollapsed ? 'Развернуть' : 'Свернуть'}
            >
              {isCollapsed
                ? <ChevronDown className="h-3.5 w-3.5" />
                : <ChevronUp className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>
      </div>

      {/* Body with adaptive smooth scroll */}
      <div className={clsx("flex-1 px-5 pb-5 pt-1 overflow-y-auto mezon-scrollbar flex flex-col min-h-0 transition-all duration-200", isCollapsed && "hidden")}>
        {error ? (
          <div className="flex items-center gap-3 p-4 rounded-xl bg-tint-red/80 border border-macos-red/20 text-macos-red">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <p className="text-[13px] font-medium leading-relaxed">{error}</p>
          </div>
        ) : isLoading && !children ? (
          <div className="space-y-3 animate-pulse">
            <div className="h-4 bg-fill-tertiary rounded-md w-[80%]" />
            <div className="h-4 bg-fill-tertiary rounded-md w-[60%]" />
            <div className="h-4 bg-fill-tertiary rounded-md w-[45%]" />
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

