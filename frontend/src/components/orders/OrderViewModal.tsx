// src/components/orders/OrderViewModal.tsx
// Карточка просмотра приказа: реквизиты, печать бланка, подписание, отмена и просмотр скана
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Ban, Download, Edit2, Eye, FileSignature, Printer, ScrollText, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { Modal, ModalActions, ModalNotice, ModalSection } from '../Modal';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { DocumentPreviewModal } from '../children/DocumentPreviewModal';
import { triggerDocumentDownload } from '../children/documentUtils';
import { ordersApi, printOrderBlank } from '../../lib/orders-api';
import type { Document } from '../../types/document';
import { ORDER_STATUS_META, ORDER_TYPE_META, type SchoolOrder } from '../../types/order';

interface OrderViewModalProps {
  order: SchoolOrder | null;
  onClose: () => void;
  onEdit: (order: SchoolOrder) => void;
  onChanged: () => void;
}

export function OrderViewModal({ order, onClose, onEdit, onChanged }: OrderViewModalProps) {
  const [busy, setBusy] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [previewDoc, setPreviewDoc] = useState<Document | null>(null);

  if (!order) return null;

  const typeMeta = ORDER_TYPE_META[order.type];
  const statusMeta = ORDER_STATUS_META[order.status];
  const employeeFullName = order.employee
    ? [order.employee.lastName, order.employee.firstName, order.employee.middleName].filter(Boolean).join(' ')
    : null;

  const handleSign = async () => {
    setBusy(true);
    try {
      await ordersApi.sign(order.id);
      toast.success(`Приказ №${order.number} подписан`);
      onChanged();
      onClose();
    } catch (error: any) {
      toast.error('Не удалось подписать приказ', { description: error?.message });
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    setBusy(true);
    try {
      await ordersApi.cancel(order.id, cancelReason.trim() || undefined);
      toast.success(`Приказ №${order.number} отменён`);
      setCancelOpen(false);
      setCancelReason('');
      onChanged();
      onClose();
    } catch (error: any) {
      toast.error('Не удалось отменить приказ', { description: error?.message });
    } finally {
      setBusy(false);
    }
  };

  const openScanPreview = () => {
    if (!order.document) return;
    setPreviewDoc({
      id: order.document.id,
      name: order.document.name,
      fileUrl: order.document.fileUrl,
      category: 'ORDER',
      fileSize: order.document.fileSize,
      fileType: order.document.fileType,
      issueDate: order.document.issueDate,
      templateId: order.templateId ?? null,
      employeeId: order.employeeId ?? null,
      childId: null,
      createdAt: order.createdAt,
    });
  };

  return (
    <>
      <Modal
        isOpen={Boolean(order)}
        onClose={onClose}
        title={`Приказ №${order.number}`}
        eyebrow={typeMeta?.label ?? order.type}
        description={order.title}
        icon={<ScrollText className="h-5 w-5" />}
        size="xl"
        meta={
          <Badge variant={statusMeta.badgeVariant} dot>
            {statusMeta.label}
          </Badge>
        }
        footer={
          <ModalActions>
            <Button variant="outline" onClick={() => printOrderBlank(order)}>
              <Printer className="h-4 w-4" /> Печать / Бланк
            </Button>
            {order.status === 'DRAFT' && (
              <Button onClick={handleSign} isLoading={busy}>
                <FileSignature className="h-4 w-4" /> Подписать
              </Button>
            )}
            {order.status !== 'CANCELLED' && (
              <Button variant="outline" onClick={() => setCancelOpen((v) => !v)} disabled={busy}>
                <Ban className="h-4 w-4" /> Отменить
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => {
                onClose();
                onEdit(order);
              }}
            >
              <Edit2 className="h-4 w-4" /> Редактировать
            </Button>
            <Button variant="ghost" onClick={onClose}>
              Закрыть
            </Button>
          </ModalActions>
        }
      >
        <div className="space-y-4">
          {order.status === 'CANCELLED' && (
            <ModalNotice title="Приказ отменён" tone="danger">
              {order.meta?.cancelReason ? `Причина отмены: ${order.meta.cancelReason}` : 'Приказ был аннулирован.'}
            </ModalNotice>
          )}

          {cancelOpen && order.status !== 'CANCELLED' && (
            <div className="rounded-xl border border-macos-red/30 bg-tint-red p-3.5 space-y-2.5">
              <p className="text-[13px] font-semibold text-[var(--text-danger)]">Отмена приказа №{order.number}</p>
              <Input
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Укажите причину отмены (необязательно)"
              />
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setCancelOpen(false)} disabled={busy}>
                  Назад
                </Button>
                <Button size="sm" variant="destructive" onClick={handleCancel} isLoading={busy}>
                  Подтвердить отмену
                </Button>
              </div>
            </div>
          )}

          <ModalSection title="Реквизиты приказа">
            <div className="mezon-modal-facts">
              <div className="mezon-modal-fact">
                <span className="mezon-modal-fact__label">Дата приказа</span>
                <span className="mezon-modal-fact__value">
                  {new Date(order.orderDate).toLocaleDateString('ru-RU')}
                </span>
              </div>
              <div className="mezon-modal-fact">
                <span className="mezon-modal-fact__label">Тип</span>
                <span className="mezon-modal-fact__value">{typeMeta?.label}</span>
              </div>
              {order.effectiveDate && (
                <div className="mezon-modal-fact">
                  <span className="mezon-modal-fact__label">Срок действия</span>
                  <span className="mezon-modal-fact__value">
                    {new Date(order.effectiveDate).toLocaleDateString('ru-RU')}
                    {order.endDate ? ` — ${new Date(order.endDate).toLocaleDateString('ru-RU')}` : ''}
                  </span>
                </div>
              )}
              {employeeFullName && order.employee && (
                <div className="mezon-modal-fact">
                  <span className="mezon-modal-fact__label">Сотрудник</span>
                  <span className="mezon-modal-fact__value">
                    <Link
                      to={`/employees?viewId=${order.employee.id}&tab=orders`}
                      onClick={onClose}
                      className="inline-flex items-center gap-1 text-accent hover:underline"
                    >
                      <UserRound className="h-3.5 w-3.5" />
                      {employeeFullName} ({order.employee.position})
                    </Link>
                  </span>
                </div>
              )}
              {order.signedBy && (
                <div className="mezon-modal-fact">
                  <span className="mezon-modal-fact__label">Подписал(а)</span>
                  <span className="mezon-modal-fact__value">
                    {order.signedBy}
                    {order.signedAt ? ` · ${new Date(order.signedAt).toLocaleDateString('ru-RU')}` : ''}
                  </span>
                </div>
              )}
              {order.basis && (
                <div className="mezon-modal-fact">
                  <span className="mezon-modal-fact__label">Основание</span>
                  <span className="mezon-modal-fact__value">{order.basis}</span>
                </div>
              )}
            </div>
          </ModalSection>

          {order.type === 'TRANSFER' && (order.meta?.newPosition || order.meta?.newRate) && (
            <ModalSection title="Условия перевода">
              <div className="mezon-modal-facts">
                {order.meta.prevPosition && (
                  <div className="mezon-modal-fact">
                    <span className="mezon-modal-fact__label">Прежняя должность</span>
                    <span className="mezon-modal-fact__value">{String(order.meta.prevPosition)}</span>
                  </div>
                )}
                {order.meta.newPosition && (
                  <div className="mezon-modal-fact">
                    <span className="mezon-modal-fact__label">Новая должность</span>
                    <span className="mezon-modal-fact__value">{String(order.meta.newPosition)}</span>
                  </div>
                )}
                {order.meta.newRate && (
                  <div className="mezon-modal-fact">
                    <span className="mezon-modal-fact__label">Новая ставка</span>
                    <span className="mezon-modal-fact__value">{String(order.meta.newRate)}</span>
                  </div>
                )}
              </div>
            </ModalSection>
          )}

          <ModalSection title="Содержание приказа">
            {order.content ? (
              <div className="rounded-xl border border-border-card bg-bg-inset p-4 text-[13.5px] leading-relaxed whitespace-pre-wrap text-text-primary">
                {order.content}
              </div>
            ) : (
              <p className="text-[13px] text-text-tertiary">Текст приказа не заполнен.</p>
            )}
          </ModalSection>

          <ModalSection title="Прикреплённый скан">
            {order.document ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-card bg-bg-inset p-3.5">
                <div className="min-w-0">
                  <p className="truncate text-[13.5px] font-medium text-text-primary">{order.document.name}</p>
                  <p className="text-[12px] text-text-tertiary">
                    Синхронизирован с реестром документов (категория «Приказ»)
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={openScanPreview}>
                    <Eye className="h-4 w-4" /> Просмотр
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => triggerDocumentDownload(order.document!)}>
                    <Download className="h-4 w-4" /> Скачать
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-[13px] text-text-tertiary">Скан приказа не прикреплён — его можно добавить через «Редактировать».</p>
            )}
          </ModalSection>
        </div>
      </Modal>

      <DocumentPreviewModal
        isOpen={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        document={previewDoc}
      />
    </>
  );
}
