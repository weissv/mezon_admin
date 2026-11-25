// src/components/orders/OrdersRegistry.tsx
// Вкладка «Приказы» в разделе «Документы»: KPI, фильтры, таблица приказов, печать и подписание
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Edit2,
  Eye,
  FileSignature,
  Paperclip,
  PlusCircle,
  Printer,
  ScrollText,
  Search,
  Trash2,
  UserRound,
} from 'lucide-react';
import { DataTable, type Column } from '../DataTable/DataTable';
import { Modal, ModalActions, ModalNotice } from '../Modal';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/button';
import { EmptyListState, ErrorState } from '../ui/EmptyState';
import { Input } from '../ui/input';
import { LoadingCard } from '../ui/LoadingState';
import { RowAction, RowActions } from '../ui/RowActions';
import { ordersApi, printOrderBlank } from '../../lib/orders-api';
import {
  ORDER_STATUS_META,
  ORDER_TYPE_META,
  ORDER_TYPE_OPTIONS,
  type OrderListStats,
  type OrderStatus,
  type OrderType,
  type SchoolOrder,
} from '../../types/order';
import { OrderFormModal } from './OrderFormModal';
import { OrderViewModal } from './OrderViewModal';

const PAGE_SIZE = 15;

export function OrdersRegistry() {
  const [items, setItems] = useState<SchoolOrder[]>([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<OrderListStats>({ total: 0, draft: 0, signed: 0, cancelled: 0, byType: {} });
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<OrderStatus | ''>('');
  const [typeFilter, setTypeFilter] = useState<OrderType | ''>('');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<SchoolOrder | null>(null);
  const [viewingOrder, setViewingOrder] = useState<SchoolOrder | null>(null);
  const [deletingOrder, setDeletingOrder] = useState<SchoolOrder | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(id);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, typeFilter, debouncedSearch]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await ordersApi.list({
        page,
        pageSize: PAGE_SIZE,
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(typeFilter ? { type: typeFilter } : {}),
        ...(debouncedSearch.trim() ? { search: debouncedSearch.trim() } : {}),
      });
      setItems(res.items);
      setTotal(res.total);
      setStats(res.stats);
    } catch (err: any) {
      setError(err?.message || 'Не удалось загрузить приказы');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, typeFilter, debouncedSearch]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleQuickSign = async (order: SchoolOrder) => {
    try {
      await ordersApi.sign(order.id);
      toast.success(`Приказ №${order.number} подписан`);
      void load();
    } catch (err: any) {
      toast.error('Ошибка подписания', { description: err?.message });
    }
  };

  const handleDelete = async () => {
    if (!deletingOrder) return;
    setDeleting(true);
    try {
      await ordersApi.remove(deletingOrder.id);
      toast.success(`Приказ №${deletingOrder.number} удалён`);
      setDeletingOrder(null);
      void load();
    } catch (err: any) {
      toast.error('Ошибка удаления', { description: err?.message });
    } finally {
      setDeleting(false);
    }
  };

  const columns: Column<SchoolOrder>[] = [
    {
      key: 'number',
      header: 'Приказ',
      render: (row) => (
        <div className="min-w-0 max-w-md space-y-0.5 py-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[12px] font-semibold text-accent">№{row.number}</span>
            <span className="text-[12px] text-text-tertiary">
              от {new Date(row.orderDate).toLocaleDateString('ru-RU')}
            </span>
            {row.document && (
              <span className="inline-flex items-center gap-1 rounded bg-fill-quaternary px-1.5 py-0.5 text-[11px] text-text-secondary">
                <Paperclip className="h-3 w-3" /> Скан
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setViewingOrder(row)}
            className="text-left font-medium text-[13.5px] text-text-primary hover:text-accent hover:underline line-clamp-1 cursor-pointer"
          >
            {row.title}
          </button>
          {row.basis && <p className="truncate text-[11.5px] text-text-tertiary">Основание: {row.basis}</p>}
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Тип',
      render: (row) => {
        const meta = ORDER_TYPE_META[row.type];
        return <Badge variant={meta.badgeVariant}>{meta.shortLabel}</Badge>;
      },
    },
    {
      key: 'employee',
      header: 'Сотрудник',
      render: (row) =>
        row.employee ? (
          <Link
            to={`/employees?viewId=${row.employee.id}&tab=orders`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-fill-quaternary px-2.5 py-1 text-[12px] font-medium text-text-primary hover:bg-accent-tint hover:text-accent transition-colors"
            onClick={(e) => e.stopPropagation()}
          >
            <UserRound className="h-3.5 w-3.5 shrink-0" />
            <span>
              {row.employee.lastName} {row.employee.firstName}
            </span>
          </Link>
        ) : (
          <span className="text-[12px] text-text-tertiary">Общий</span>
        ),
    },
    {
      key: 'status',
      header: 'Статус',
      render: (row) => {
        const meta = ORDER_STATUS_META[row.status];
        return (
          <div className="space-y-0.5">
            <Badge variant={meta.badgeVariant} dot>
              {meta.label}
            </Badge>
            {row.effectiveDate && (
              <p className="text-[11.5px] text-text-tertiary">
                {row.endDate
                  ? `${new Date(row.effectiveDate).toLocaleDateString('ru-RU')} — ${new Date(row.endDate).toLocaleDateString('ru-RU')}`
                  : `с ${new Date(row.effectiveDate).toLocaleDateString('ru-RU')}`}
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (row) => (
        <RowActions>
          <RowAction label="Открыть приказ" icon={<Eye className="h-4 w-4" />} onClick={() => setViewingOrder(row)} />
          <RowAction label="Печать / бланк" icon={<Printer className="h-4 w-4" />} onClick={() => printOrderBlank(row)} />
          {row.status === 'DRAFT' && (
            <RowAction
              label="Подписать"
              tone="success"
              icon={<FileSignature className="h-4 w-4" />}
              onClick={() => handleQuickSign(row)}
            />
          )}
          <RowAction
            label="Редактировать"
            icon={<Edit2 className="h-4 w-4" />}
            onClick={() => {
              setEditingOrder(row);
              setFormOpen(true);
            }}
          />
          <RowAction
            label="Удалить"
            tone="danger"
            icon={<Trash2 className="h-4 w-4" />}
            onClick={() => setDeletingOrder(row)}
          />
        </RowActions>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <dl className="mezon-stats">
        <div className="mezon-stat">
          <dt className="mezon-stat__label">Всего приказов</dt>
          <dd className="mezon-stat__value">{stats.total}</dd>
        </div>
        <div className="mezon-stat mezon-stat--accent">
          <dt className="mezon-stat__label">Подписано</dt>
          <dd className="mezon-stat__value">{stats.signed}</dd>
        </div>
        <div className="mezon-stat">
          <dt className="mezon-stat__label">Черновики</dt>
          <dd className="mezon-stat__value">{stats.draft}</dd>
        </div>
        <div className="mezon-stat">
          <dt className="mezon-stat__label">Отменено</dt>
          <dd className="mezon-stat__value">{stats.cancelled}</dd>
        </div>
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="mezon-filter-chips" role="group" aria-label="Статус приказа">
          {([
            { id: '' as const, label: 'Все', count: stats.total, tone: '' },
            { id: 'SIGNED' as const, label: 'Подписанные', count: stats.signed, tone: 'success' },
            { id: 'DRAFT' as const, label: 'Черновики', count: stats.draft, tone: 'warning' },
            { id: 'CANCELLED' as const, label: 'Отменённые', count: stats.cancelled, tone: 'danger' },
          ]).map((chip) => {
            const active = statusFilter === chip.id;
            return (
              <button
                key={chip.id || 'all'}
                type="button"
                aria-pressed={active}
                onClick={() => setStatusFilter(chip.id)}
                className={clsx('mezon-filter-chip', active && 'mezon-filter-chip--active')}
              >
                {chip.tone && <span className={`mezon-filter-chip__dot mezon-filter-chip__dot--${chip.tone}`} />}
                {chip.label}
                <span className="mezon-filter-chip__count">{chip.count}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            className="mezon-field !w-auto min-w-[190px]"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as OrderType | '')}
            aria-label="Тип приказа"
          >
            <option value="">Все типы приказов</option>
            {ORDER_TYPE_OPTIONS.map((t) => (
              <option key={t} value={t}>
                {ORDER_TYPE_META[t].label}
              </option>
            ))}
          </select>

          <div className="mezon-input-shell min-w-[230px]">
            <Search className="mezon-input-shell__icon h-4 w-4" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Номер, тема, сотрудник"
            />
          </div>

          <Button
            onClick={() => {
              setEditingOrder(null);
              setFormOpen(true);
            }}
          >
            <PlusCircle className="h-4 w-4" />
            Выписать приказ
          </Button>
        </div>
      </div>

      <DataTable
        columns={columns}
        data={items}
        page={page}
        pageSize={PAGE_SIZE}
        total={total}
        onPageChange={setPage}
        density="compact"
        onRowClick={(row) => setViewingOrder(row)}
        emptyState={
          loading ? (
            <LoadingCard message="Загружаем приказы..." height={220} />
          ) : error ? (
            <ErrorState message={error} onRetry={load} className="py-10" />
          ) : (
            <EmptyListState
              title="Приказы не найдены"
              description="Измените фильтры или выпишите первый кадровый или административный приказ."
              onAction={() => {
                setEditingOrder(null);
                setFormOpen(true);
              }}
              actionLabel="Выписать приказ"
              className="py-10"
            />
          )
        }
      />

      <OrderFormModal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        initialOrder={editingOrder}
        onSuccess={() => void load()}
      />

      <OrderViewModal
        order={viewingOrder}
        onClose={() => setViewingOrder(null)}
        onEdit={(order) => {
          setEditingOrder(order);
          setFormOpen(true);
        }}
        onChanged={() => void load()}
      />

      <Modal
        isOpen={Boolean(deletingOrder)}
        onClose={() => setDeletingOrder(null)}
        title="Удаление приказа"
        eyebrow="Опасное действие"
        description="Запись приказа будет удалена из журнала приказов."
        icon={<AlertTriangle className="h-5 w-5" />}
        tone="danger"
        closeOnBackdrop={!deleting}
        closeOnEscape={!deleting}
        footer={
          <ModalActions>
            <Button variant="outline" onClick={() => setDeletingOrder(null)} disabled={deleting}>
              Отмена
            </Button>
            <Button variant="destructive" onClick={handleDelete} isLoading={deleting}>
              Удалить
            </Button>
          </ModalActions>
        }
      >
        {deletingOrder && (
          <ModalNotice title={`Приказ №${deletingOrder.number}`} tone="danger">
            Вы действительно хотите удалить «{deletingOrder.title}»? Если к приказу был прикреплён скан, он останется в общем реестре документов.
          </ModalNotice>
        )}
      </Modal>
    </div>
  );
}
