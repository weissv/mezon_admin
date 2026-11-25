// src/components/orders/EmployeeOrdersSection.tsx
// Вкладка «Приказы» внутри кадрового досье сотрудника
import { useCallback, useEffect, useState } from 'react';
import { Edit2, Eye, FileSignature, Paperclip, PlusCircle, Printer, ScrollText } from 'lucide-react';
import { toast } from 'sonner';
import { ordersApi, printOrderBlank } from '../../lib/orders-api';
import { ORDER_STATUS_META, ORDER_TYPE_META, type OrderEmployeeRef, type SchoolOrder } from '../../types/order';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/button';
import { LoadingCard } from '../ui/LoadingState';
import { OrderFormModal } from './OrderFormModal';
import { OrderViewModal } from './OrderViewModal';

interface EmployeeOrdersSectionProps {
  employee: OrderEmployeeRef;
  initialOrders?: SchoolOrder[];
  onUpdated?: () => void;
}

export function EmployeeOrdersSection({ employee, initialOrders, onUpdated }: EmployeeOrdersSectionProps) {
  const [orders, setOrders] = useState<SchoolOrder[]>(initialOrders || []);
  const [loading, setLoading] = useState(!initialOrders);
  const [formOpen, setFormOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<SchoolOrder | null>(null);
  const [viewingOrder, setViewingOrder] = useState<SchoolOrder | null>(null);

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    try {
      const res = await ordersApi.list({ employeeId: employee.id, pageSize: 100 });
      setOrders(res.items);
    } catch (err: any) {
      toast.error('Не удалось загрузить приказы сотрудника', { description: err?.message });
    } finally {
      setLoading(false);
    }
  }, [employee.id]);

  useEffect(() => {
    if (initialOrders) {
      setOrders(initialOrders);
      setLoading(false);
    } else {
      void fetchOrders();
    }
  }, [employee.id, initialOrders, fetchOrders]);

  const handleQuickSign = async (order: SchoolOrder) => {
    try {
      await ordersApi.sign(order.id);
      toast.success(`Приказ №${order.number} подписан`);
      await fetchOrders();
      onUpdated?.();
    } catch (err: any) {
      toast.error('Ошибка подписания', { description: err?.message });
    }
  };

  const handleSuccess = async () => {
    await fetchOrders();
    onUpdated?.();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-card bg-surface-primary p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-tint text-accent">
            <ScrollText className="h-5 w-5" />
          </div>
          <div>
            <h4 className="text-[14.5px] font-semibold text-text-primary">Кадровые приказы сотрудника</h4>
            <p className="text-[12px] text-text-tertiary">
              Приём, перевод, отпуска, больничные, поощрения и увольнение. Синхронизируется с реестром документов.
            </p>
          </div>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setEditingOrder(null);
            setFormOpen(true);
          }}
        >
          <PlusCircle className="h-4 w-4" />
          Выписать приказ
        </Button>
      </div>

      {loading ? (
        <LoadingCard message="Загружаем приказы…" height={160} />
      ) : orders.length === 0 ? (
        <div className="rounded-xl border border-border-card bg-bg-inset p-8 text-center">
          <ScrollText className="mx-auto mb-2 h-8 w-8 text-text-tertiary" />
          <p className="text-[13.5px] font-medium text-text-primary">По сотруднику пока нет приказов</p>
          <p className="mt-1 text-[12.5px] text-text-tertiary">
            Выпишите первый приказ — при подписании он автоматически отразится в карточке и табеле.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {orders.map((order) => {
            const typeMeta = ORDER_TYPE_META[order.type];
            const statusMeta = ORDER_STATUS_META[order.status];
            return (
              <div
                key={order.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-border-card bg-surface-primary p-3.5 hover:border-border-strong transition-colors"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[12px] font-semibold text-accent">№{order.number}</span>
                    <Badge variant={typeMeta.badgeVariant}>{typeMeta.shortLabel}</Badge>
                    <Badge variant={statusMeta.badgeVariant} dot>
                      {statusMeta.label}
                    </Badge>
                    {order.document && (
                      <span className="inline-flex items-center gap-1 rounded bg-fill-quaternary px-1.5 py-0.5 text-[11px] text-text-secondary">
                        <Paperclip className="h-3 w-3" /> Скан
                      </span>
                    )}
                  </div>
                  <p className="font-medium text-[13.5px] text-text-primary">{order.title}</p>
                  <p className="text-[12px] text-text-tertiary">
                    Дата: {new Date(order.orderDate).toLocaleDateString('ru-RU')}
                    {order.effectiveDate
                      ? ` · Действует ${order.endDate ? `${new Date(order.effectiveDate).toLocaleDateString('ru-RU')} — ${new Date(order.endDate).toLocaleDateString('ru-RU')}` : `с ${new Date(order.effectiveDate).toLocaleDateString('ru-RU')}`}`
                      : ''}
                    {order.basis ? ` · Основание: ${order.basis}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <Button size="sm" variant="outline" onClick={() => setViewingOrder(order)} title="Открыть">
                    <Eye className="h-3.5 w-3.5" /> Открыть
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => printOrderBlank(order)} title="Печать бланка">
                    <Printer className="h-3.5 w-3.5" />
                  </Button>
                  {order.status === 'DRAFT' && (
                    <Button size="sm" onClick={() => handleQuickSign(order)} title="Подписать приказ">
                      <FileSignature className="h-3.5 w-3.5" /> Подписать
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setEditingOrder(order);
                      setFormOpen(true);
                    }}
                    title="Редактировать"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <OrderFormModal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        initialOrder={editingOrder}
        fixedEmployee={employee}
        onSuccess={() => void handleSuccess()}
      />

      <OrderViewModal
        order={viewingOrder}
        onClose={() => setViewingOrder(null)}
        onEdit={(order) => {
          setEditingOrder(order);
          setFormOpen(true);
        }}
        onChanged={() => void handleSuccess()}
      />
    </div>
  );
}
