// src/components/DataTable/DataTable.tsx
import Papa from "papaparse";
import React from "react";
import clsx from "clsx";
import { ChevronLeft, ChevronRight, Download, Rows3 } from "lucide-react";
import { EmptyState } from "../ui/EmptyState";

export type Column<T> = {
  key: string;
  header: string;
  render?: (row: T) => React.ReactNode;
  width?: string;
  className?: string;
  align?: "left" | "center" | "right";
};

export function DataTable<T extends Record<string, any>>({
  data,
  columns,
  page,
  pageSize,
  total,
  onPageChange,
  wrapCells = false,
  title,
  description,
  toolbar,
  emptyState,
  density = "comfortable",
  onRowClick,
  getRowDomId,
  getRowClassName,
  onExport,
}: {
  data: T[];
  columns: Column<T>[];
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  wrapCells?: boolean;
  title?: string;
  description?: string;
  toolbar?: React.ReactNode;
  emptyState?: React.ReactNode;
  density?: "comfortable" | "compact";
  onRowClick?: (row: T) => void;
  getRowDomId?: (row: T) => string | undefined;
  getRowClassName?: (row: T) => string | undefined;
  /** Своя выгрузка (например, серверная со всеми фильтрами) вместо CSV текущей страницы */
  onExport?: () => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, total);
  const isCompact = density === "compact";

  const headerCellCls = wrapCells
    ? clsx(
        "whitespace-normal align-middle text-[12px] font-medium text-text-tertiary select-none",
        isCompact ? "px-3.5 h-9" : "px-4 h-10",
      )
    : clsx(
        "whitespace-nowrap text-[12px] font-medium text-text-tertiary select-none",
        isCompact ? "px-3.5 h-9" : "px-4 h-10",
      );

  const bodyCellCls = wrapCells
    ? clsx(
        "whitespace-normal break-words align-middle text-text-primary transition-colors",
        isCompact ? "px-3.5 py-2.5 text-[13px]" : "px-4 py-3 text-[13.5px]",
      )
    : clsx(
        "whitespace-nowrap text-text-primary transition-colors",
        isCompact ? "px-3.5 py-2.5 text-[13px]" : "px-4 py-3 text-[13.5px]",
      );

  // Таблица с переносами держит минимальную ширину: на телефоне она прокручивается
  // по горизонтали, а не сжимает колонки до одной буквы.
  const tableCls = wrapCells ? "w-full min-w-[880px] table-fixed" : "w-full";

  const downloadCsv = () => {
    const rows = data.map((row) =>
      Object.fromEntries(
        columns.map((c) => [String(c.header), c.key in row ? row[c.key as keyof T] : ""])
      )
    );
    const csv = Papa.unparse(rows);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `export-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mezon-surface rounded-[14px] border border-border-card bg-surface-primary shadow-card overflow-hidden">
      {(title || description || toolbar) && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 border-b border-separator">
          <div className="min-w-0">
            {title ? <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-text-primary">{title}</h2> : null}
            {description ? <p className="text-[13px] text-text-tertiary mt-0.5 leading-relaxed">{description}</p> : null}
          </div>
          {toolbar ? <div className="flex items-center gap-2.5 shrink-0">{toolbar}</div> : null}
        </div>
      )}

      <div className="flex items-center justify-between gap-3 px-5 py-2.5 border-b border-separator bg-surface-primary">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-text-tertiary tabular-nums">
            <Rows3 className="h-3.5 w-3.5 text-text-tertiary" />
            {total === 0 ? "Нет записей" : `${rangeStart}–${rangeEnd} из ${total}`}
          </span>
        </div>
        <button
          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md text-[12.5px] font-medium text-text-secondary hover:text-text-primary hover:bg-fill-tertiary transition-colors cursor-pointer"
          onClick={onExport ?? downloadCsv}
          type="button"
        >
          <Download className="h-3.5 w-3.5" />
          Экспорт CSV
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className={tableCls}>
          <thead>
            <tr className="border-b border-separator bg-bg-inset/70">
              {columns.map((c) => {
                const alignCls =
                  c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : "text-left";
                return (
                  <th
                    key={c.key}
                    className={clsx(headerCellCls, alignCls, c.className)}
                    style={c.width ? { width: c.width } : undefined}
                  >
                    {c.header}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-separator">
            {data.length === 0 ? (
              <tr>
                <td
                  className="p-0"
                  colSpan={columns.length}
                >
                  {emptyState ?? (
                    <EmptyState
                      icon={Rows3}
                      title="Нет данных"
                      description="Таблица пока не содержит записей по выбранным параметрам."
                      size="sm"
                      className="py-12"
                    />
                  )}
                </td>
              </tr>
            ) : (
              data.map((row, i) => (
                <tr
                  key={row.id ?? i}
                  id={getRowDomId?.(row)}
                  onClick={(e) => {
                    if (!onRowClick) return;
                    const target = e.target as HTMLElement;
                    if (target.closest('button, a, input, select, textarea, [data-prevent-row-click]')) {
                      return;
                    }
                    onRowClick(row);
                  }}
                  className={clsx(
                    "transition-colors duration-150",
                    onRowClick ? "cursor-pointer hover:bg-accent/[0.05] active:bg-accent/[0.08]" : "hover:bg-fill-quaternary",
                    'bg-transparent',
                    getRowClassName?.(row)
                  )}
                >
                  {columns.map((c) => {
                    const alignCls =
                      c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : "text-left";
                    return (
                      <td
                        key={c.key}
                        className={clsx(bodyCellCls, alignCls, c.className)}
                        style={c.width ? { width: c.width } : undefined}
                      >
                        {c.render
                          ? c.render(row)
                          : c.key in row
                          ? String(row[c.key as keyof T] ?? "")
                          : ""}
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between gap-4 px-5 py-3 border-t border-separator">
        <div className="text-[12px] text-text-tertiary">
          Всего записей: <span className="font-semibold text-text-primary tabular-nums">{total}</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md text-[12.5px] font-medium text-text-secondary bg-surface-primary border border-border-field hover:bg-bg-inset hover:text-text-primary disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Назад
          </button>
          <span className="px-3 text-[12px] text-text-secondary tabular-nums font-semibold">
            {page} / {pages}
          </span>
          <button
            disabled={page >= pages}
            onClick={() => onPageChange(page + 1)}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md text-[12.5px] font-medium text-text-secondary bg-surface-primary border border-border-field hover:bg-bg-inset hover:text-text-primary disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            Вперёд
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

