// src/components/orders/OrderFormModal.tsx
// Форма создания и редактирования приказа (с автонумерацией, шаблонами, сканом и синхронизацией)
import { useEffect, useMemo, useState } from 'react';
import { FileSignature, RefreshCw, ScrollText, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { Modal, ModalActions, ModalNotice, ModalSection } from '../Modal';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { FileUpload } from '../ui/FileUpload';
import { api } from '../../lib/api';
import { interpolateOrderTemplate, ordersApi } from '../../lib/orders-api';
import type { DocumentTemplate } from '../../types/document';
import {
  ORDER_TYPE_META,
  ORDER_TYPE_OPTIONS,
  type OrderEmployeeRef,
  type OrderType,
  type SchoolOrder,
} from '../../types/order';

interface OrderFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (order: SchoolOrder) => void;
  initialOrder?: SchoolOrder | null;
  fixedEmployee?: OrderEmployeeRef | null;
  defaultType?: OrderType;
}

function toDateInput(value?: string | null): string {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().split('T')[0];
}

function todayInput(): string {
  return new Date().toISOString().split('T')[0];
}

function defaultTitleFor(type: OrderType, emp?: OrderEmployeeRef | null): string {
  const label = ORDER_TYPE_META[type]?.label ?? 'Приказ';
  if (!emp) return label;
  const full = [emp.lastName, emp.firstName].filter(Boolean).join(' ');
  return `${label}: ${full}`;
}

export function OrderFormModal({
  isOpen,
  onClose,
  onSuccess,
  initialOrder,
  fixedEmployee,
  defaultType = 'GENERAL',
}: OrderFormModalProps) {
  const isEditing = Boolean(initialOrder);
  const [employees, setEmployees] = useState<OrderEmployeeRef[]>([]);
  const [templates, setTemplates] = useState<DocumentTemplate[]>([]);
  const [refsLoading, setRefsLoading] = useState(false);

  const [type, setType] = useState<OrderType>(defaultType);
  const [number, setNumber] = useState('');
  const [numberTouched, setNumberTouched] = useState(false);
  const [title, setTitle] = useState('');
  const [titleTouched, setTitleTouched] = useState(false);
  const [employeeId, setEmployeeId] = useState<string>('');
  const [orderDate, setOrderDate] = useState(todayInput());
  const [effectiveDate, setEffectiveDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [templateId, setTemplateId] = useState<string>('');
  const [content, setContent] = useState('');
  const [basis, setBasis] = useState('');
  const [signedBy, setSignedBy] = useState('');
  const [fileUrl, setFileUrl] = useState('');
  const [fileName, setFileName] = useState('');
  const [removedInitialScan, setRemovedInitialScan] = useState(false);

  const [newPosition, setNewPosition] = useState('');
  const [newRate, setNewRate] = useState('');
  const [bonusAmount, setBonusAmount] = useState('');

  const [applyToEmployee, setApplyToEmployee] = useState(true);
  const [syncAttendance, setSyncAttendance] = useState(true);
  const [saving, setSaving] = useState(false);
  const [fetchingNumber, setFetchingNumber] = useState(false);

  // Загружаем справочники (сотрудники и шаблоны) при открытии
  useEffect(() => {
    if (!isOpen) return;
    setRefsLoading(true);
    Promise.all([
      fixedEmployee ? Promise.resolve({ items: [fixedEmployee] }) : api.get('/api/employees?pageSize=200').catch(() => ({ items: [] })),
      api.get('/api/documents/templates').catch(() => []),
    ])
      .then(([empRes, tplRes]) => {
        const empList = Array.isArray(empRes) ? empRes : empRes?.items || [];
        setEmployees(empList);
        setTemplates(Array.isArray(tplRes) ? tplRes : []);
      })
      .finally(() => setRefsLoading(false));
  }, [isOpen, fixedEmployee]);

  // Инициализация полей
  useEffect(() => {
    if (!isOpen) return;
    if (initialOrder) {
      setType(initialOrder.type);
      setNumber(initialOrder.number);
      setNumberTouched(true);
      setTitle(initialOrder.title);
      setTitleTouched(true);
      setEmployeeId(initialOrder.employeeId ? String(initialOrder.employeeId) : '');
      setOrderDate(toDateInput(initialOrder.orderDate) || todayInput());
      setEffectiveDate(toDateInput(initialOrder.effectiveDate));
      setEndDate(toDateInput(initialOrder.endDate));
      setTemplateId(initialOrder.templateId ? String(initialOrder.templateId) : '');
      setContent(initialOrder.content || '');
      setBasis(initialOrder.basis || '');
      setSignedBy(initialOrder.signedBy || '');
      setFileUrl(initialOrder.document?.fileUrl || '');
      setFileName(initialOrder.document?.name || '');
      setRemovedInitialScan(false);
      setNewPosition(String(initialOrder.meta?.newPosition ?? ''));
      setNewRate(initialOrder.meta?.newRate != null ? String(initialOrder.meta.newRate) : '');
      setBonusAmount(initialOrder.meta?.amount != null ? String(initialOrder.meta.amount) : '');
      setApplyToEmployee(true);
      setSyncAttendance(true);
    } else {
      const startType = defaultType;
      setType(startType);
      setNumber('');
      setNumberTouched(false);
      setEmployeeId(fixedEmployee ? String(fixedEmployee.id) : '');
      setTitle(defaultTitleFor(startType, fixedEmployee));
      setTitleTouched(false);
      setOrderDate(todayInput());
      setEffectiveDate('');
      setEndDate('');
      setTemplateId('');
      setContent('');
      setBasis('');
      setSignedBy('');
      setFileUrl('');
      setFileName('');
      setRemovedInitialScan(false);
      setNewPosition(fixedEmployee?.position || '');
      setNewRate(fixedEmployee?.rate ? String(fixedEmployee.rate) : '');
      setBonusAmount('');
      setApplyToEmployee(true);
      setSyncAttendance(true);
    }
  }, [isOpen, initialOrder, fixedEmployee, defaultType]);

  const selectedEmployee = useMemo(() => {
    if (fixedEmployee && String(fixedEmployee.id) === employeeId) return fixedEmployee;
    return employees.find((e) => String(e.id) === employeeId) ?? null;
  }, [employees, employeeId, fixedEmployee]);

  // Автоподбор номера при создании (если пользователь не менял номер вручную)
  useEffect(() => {
    if (!isOpen || isEditing || numberTouched) return;
    const year = orderDate ? new Date(orderDate).getUTCFullYear() : undefined;
    let active = true;
    setFetchingNumber(true);
    ordersApi
      .nextNumber(type, year)
      .then((res) => {
        if (active && res?.number) setNumber(res.number);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setFetchingNumber(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, isEditing, type, orderDate, numberTouched]);

  // Автоподсказка заголовка при смене типа/сотрудника для нового приказа
  useEffect(() => {
    if (!isOpen || isEditing || titleTouched) return;
    setTitle(defaultTitleFor(type, selectedEmployee));
  }, [isOpen, isEditing, type, selectedEmployee, titleTouched]);

  const refreshAutoNumber = async () => {
    setFetchingNumber(true);
    try {
      const year = orderDate ? new Date(orderDate).getUTCFullYear() : undefined;
      const res = await ordersApi.nextNumber(type, year);
      setNumber(res.number);
      setNumberTouched(false);
    } catch {
      toast.error('Не удалось подобрать номер');
    } finally {
      setFetchingNumber(false);
    }
  };

  const applySelectedTemplate = () => {
    const tpl = templates.find((t) => String(t.id) === templateId);
    if (!tpl) {
      toast.info('Выберите шаблон из списка');
      return;
    }
    const fullName = selectedEmployee
      ? [selectedEmployee.lastName, selectedEmployee.firstName, selectedEmployee.middleName].filter(Boolean).join(' ')
      : '';
    const filled = interpolateOrderTemplate(tpl.content, {
      fullName,
      position: selectedEmployee?.position,
      rate: selectedEmployee?.rate,
      hireDate: selectedEmployee?.hireDate,
      number,
      orderDate,
      effectiveDate,
      endDate,
      basis,
    });
    setContent(filled);
    toast.success('Текст шаблона подставлен с данными сотрудника и приказа');
  };

  const handleSubmit = async (targetStatus: 'DRAFT' | 'SIGNED') => {
    if (!title.trim() || title.trim().length < 2) {
      toast.error('Укажите заголовок приказа');
      return;
    }
    if (!orderDate) {
      toast.error('Укажите дату приказа');
      return;
    }

    const metaPayload: Record<string, unknown> = {
      ...(initialOrder?.meta || {}),
    };
    if (type === 'TRANSFER') {
      if (newPosition.trim()) metaPayload.newPosition = newPosition.trim();
      if (newRate && Number(newRate) > 0) metaPayload.newRate = Number(newRate);
    }
    if (type === 'BONUS' && bonusAmount !== '') {
      metaPayload.amount = Number(bonusAmount);
    }

    setSaving(true);
    try {
      const basePayload = {
        number: number.trim() || undefined,
        title: title.trim(),
        type,
        orderDate: new Date(`${orderDate}T00:00:00.000Z`).toISOString(),
        effectiveDate: effectiveDate ? new Date(`${effectiveDate}T00:00:00.000Z`).toISOString() : null,
        endDate: endDate ? new Date(`${endDate}T00:00:00.000Z`).toISOString() : null,
        content: content.trim() || null,
        basis: basis.trim() || null,
        signedBy: signedBy.trim() || null,
        employeeId: employeeId ? Number(employeeId) : null,
        templateId: templateId ? Number(templateId) : null,
        ...(fileUrl ? { fileUrl, fileName: fileName || undefined } : {}),
        ...(removedInitialScan && !fileUrl ? { removeScan: true } : {}),
        applyToEmployee,
        syncAttendance,
        meta: Object.keys(metaPayload).length ? metaPayload : null,
      };

      const saved = isEditing && initialOrder
        ? await ordersApi.update(initialOrder.id, {
            ...basePayload,
            status: initialOrder.status === 'DRAFT' ? targetStatus : initialOrder.status,
          })
        : await ordersApi.create({
            ...basePayload,
            status: targetStatus,
          });

      toast.success(
        targetStatus === 'SIGNED' && (!isEditing || initialOrder?.status === 'DRAFT')
          ? `Приказ №${saved.number} подписан`
          : isEditing
            ? 'Приказ обновлён'
            : 'Черновик приказа создан'
      );
      onSuccess(saved);
      onClose();
    } catch (error: any) {
      toast.error('Не удалось сохранить приказ', { description: error?.message });
    } finally {
      setSaving(false);
    }
  };

  const showPeriodFields = type === 'VACATION' || type === 'SICK_LEAVE' || type === 'BUSINESS_TRIP' || type === 'TRANSFER' || type === 'HIRE' || type === 'FIRE';
  const showEndDate = type === 'VACATION' || type === 'SICK_LEAVE' || type === 'BUSINESS_TRIP' || Boolean(endDate);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEditing ? `Редактировать приказ №${initialOrder?.number}` : 'Новый приказ'}
      eyebrow="Приказы и распоряжения"
      description="Приказ сохраняется в реестре документов, в личном деле сотрудника и может автоматически обновить кадровые параметры или табель."
      icon={<ScrollText className="h-5 w-5" />}
      size="xl"
      closeOnBackdrop={!saving}
      closeOnEscape={!saving}
      footer={
        <ModalActions>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Отмена
          </Button>
          {(!isEditing || initialOrder?.status === 'DRAFT') && (
            <Button type="button" variant="outline" onClick={() => handleSubmit('DRAFT')} disabled={saving}>
              Сохранить черновик
            </Button>
          )}
          <Button
            type="button"
            onClick={() => handleSubmit(isEditing && initialOrder?.status !== 'DRAFT' ? 'SIGNED' : 'SIGNED')}
            isLoading={saving}
          >
            <FileSignature className="h-4 w-4" />
            {isEditing && initialOrder?.status !== 'DRAFT' ? 'Сохранить изменения' : 'Подписать и сохранить'}
          </Button>
        </ModalActions>
      }
    >
      <div className="mezon-modal-form">
        <ModalSection title="Основные реквизиты">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="mezon-form-label">Тип приказа</label>
              <select
                className="mezon-field"
                value={type}
                onChange={(e) => setType(e.target.value as OrderType)}
              >
                {ORDER_TYPE_OPTIONS.map((t) => (
                  <option key={t} value={t}>
                    {ORDER_TYPE_META[t].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mezon-form-label">Номер приказа</label>
              <div className="flex gap-2">
                <Input
                  value={number}
                  onChange={(e) => {
                    setNumber(e.target.value);
                    setNumberTouched(true);
                  }}
                  placeholder={fetchingNumber ? 'Подбираем…' : 'Например: П-001/2026'}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={refreshAutoNumber}
                  disabled={fetchingNumber}
                  title="Подобрать следующий номер"
                >
                  <RefreshCw className={`h-4 w-4 ${fetchingNumber ? 'animate-spin' : ''}`} />
                </Button>
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="mezon-form-label">Заголовок / Суть приказа *</label>
              <Input
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setTitleTouched(true);
                }}
                placeholder="Например: О предоставлении ежегодного отпуска Иванову И.И."
              />
            </div>

            <div>
              <label className="mezon-form-label">Сотрудник (если приказ персональный)</label>
              {fixedEmployee ? (
                <Input
                  readOnly
                  value={`${fixedEmployee.lastName} ${fixedEmployee.firstName} — ${fixedEmployee.position}`}
                />
              ) : (
                <select
                  className="mezon-field"
                  value={employeeId}
                  disabled={refsLoading}
                  onChange={(e) => setEmployeeId(e.target.value)}
                >
                  <option value="">Общий приказ (без привязки к сотруднику)</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.lastName} {emp.firstName} — {emp.position}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label className="mezon-form-label">Дата приказа *</label>
              <Input type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} />
            </div>

            {showPeriodFields && (
              <div>
                <label className="mezon-form-label">
                  {type === 'FIRE' ? 'Дата увольнения' : type === 'HIRE' ? 'Дата выхода на работу' : 'Дата начала действия'}
                </label>
                <Input type="date" value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} />
              </div>
            )}

            {showEndDate && (
              <div>
                <label className="mezon-form-label">Дата окончания (включительно)</label>
                <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              </div>
            )}
          </div>

          {type === 'TRANSFER' && (
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-border-card bg-bg-inset p-3">
              <div>
                <label className="mezon-form-label">Новая должность</label>
                <Input
                  value={newPosition}
                  onChange={(e) => setNewPosition(e.target.value)}
                  placeholder={selectedEmployee?.position || 'Например: Старший преподаватель'}
                />
              </div>
              <div>
                <label className="mezon-form-label">Новая ставка</label>
                <Input
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={newRate}
                  onChange={(e) => setNewRate(e.target.value)}
                  placeholder={selectedEmployee?.rate ? String(selectedEmployee.rate) : '1.0'}
                />
              </div>
            </div>
          )}

          {type === 'BONUS' && (
            <div className="mt-3">
              <label className="mezon-form-label">Сумма поощрения / премии (необязательно)</label>
              <Input
                type="number"
                min="0"
                value={bonusAmount}
                onChange={(e) => setBonusAmount(e.target.value)}
                placeholder="Например: 500000"
              />
            </div>
          )}

          {employeeId && (type === 'HIRE' || type === 'FIRE' || type === 'TRANSFER') && (
            <label className="mt-3 flex cursor-pointer items-center gap-2 text-[13px] text-text-secondary">
              <input
                type="checkbox"
                checked={applyToEmployee}
                onChange={(e) => setApplyToEmployee(e.target.checked)}
              />
              <span>Автоматически обновить данные в карточке сотрудника при подписании</span>
            </label>
          )}

          {employeeId && (type === 'VACATION' || type === 'SICK_LEAVE') && (
            <label className="mt-3 flex cursor-pointer items-center gap-2 text-[13px] text-text-secondary">
              <input
                type="checkbox"
                checked={syncAttendance}
                onChange={(e) => setSyncAttendance(e.target.checked)}
              />
              <span>Автоматически отметить период в табеле посещаемости сотрудников</span>
            </label>
          )}
        </ModalSection>

        <ModalSection title="Текст приказа и скан">
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex-1 min-w-[200px]">
              <label className="mezon-form-label">Шаблон приказа</label>
              <select
                className="mezon-field"
                value={templateId}
                disabled={refsLoading}
                onChange={(e) => setTemplateId(e.target.value)}
              >
                <option value="">Без шаблона</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={applySelectedTemplate} disabled={!templateId}>
              <Sparkles className="h-4 w-4" /> Подставить шаблон
            </Button>
          </div>

          <div>
            <label className="mezon-form-label">Текст (приказывающая часть)</label>
            <textarea
              rows={5}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="ПРИКАЗЫВАЮ: ..."
              className="mezon-field mezon-textarea"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="mezon-form-label">Основание</label>
              <Input
                value={basis}
                onChange={(e) => setBasis(e.target.value)}
                placeholder="Заявление сотрудника от ..."
              />
            </div>
            <div>
              <label className="mezon-form-label">Подписал(а)</label>
              <Input
                value={signedBy}
                onChange={(e) => setSignedBy(e.target.value)}
                placeholder="Директор школы"
              />
            </div>
          </div>

          <FileUpload
            label="Скан подписанного приказа (PDF / изображение)"
            value={fileUrl}
            onChange={(url, name) => {
              setFileUrl(url);
              setFileName(name);
              if (!url && initialOrder?.documentId) {
                setRemovedInitialScan(true);
              } else if (url) {
                setRemovedInitialScan(false);
              }
            }}
          />

          {initialOrder?.status === 'SIGNED' && (
            <ModalNotice title="Приказ подписан" tone="info">
              Приказ уже подписан. Редактирование обновит реквизиты и прикреплённый скан в реестре.
            </ModalNotice>
          )}
        </ModalSection>
      </div>
    </Modal>
  );
}
