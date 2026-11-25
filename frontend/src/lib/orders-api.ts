// src/lib/orders-api.ts
// API-клиент и утилиты для приказов (генерация номера, подстановка шаблона, печать бланка)
import { api } from './api';
import {
  ORDER_TYPE_META,
  type CreateOrderPayload,
  type OrderFilters,
  type OrderListResponse,
  type OrderType,
  type SchoolOrder,
  type UpdateOrderPayload,
} from '../types/order';

export const ordersApi = {
  list(filters: OrderFilters = {}): Promise<OrderListResponse> {
    return api.get<OrderListResponse>('/api/orders', filters);
  },

  get(id: number): Promise<SchoolOrder> {
    return api.get<SchoolOrder>(`/api/orders/${id}`);
  },

  nextNumber(type: OrderType, year?: number): Promise<{ number: string; prefix: string; year: number }> {
    return api.get('/api/orders/next-number', { type, ...(year ? { year } : {}) });
  },

  create(payload: CreateOrderPayload): Promise<SchoolOrder> {
    return api.post<SchoolOrder>('/api/orders', payload);
  },

  update(id: number, payload: UpdateOrderPayload): Promise<SchoolOrder> {
    return api.put<SchoolOrder>(`/api/orders/${id}`, payload);
  },

  sign(
    id: number,
    payload: { signedBy?: string | null; signedAt?: string | null; applyToEmployee?: boolean; syncAttendance?: boolean } = {}
  ): Promise<SchoolOrder> {
    return api.post<SchoolOrder>(`/api/orders/${id}/sign`, payload);
  },

  cancel(id: number, reason?: string): Promise<SchoolOrder> {
    return api.post<SchoolOrder>(`/api/orders/${id}/cancel`, reason ? { reason } : {});
  },

  remove(id: number): Promise<void> {
    return api.delete(`/api/orders/${id}`);
  },
};

export interface OrderTemplateContext {
  fullName?: string;
  position?: string;
  rate?: string | number;
  hireDate?: string;
  number?: string;
  orderDate?: string;
  effectiveDate?: string;
  endDate?: string;
  basis?: string;
}

function formatRuDate(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('ru-RU');
}

export function interpolateOrderTemplate(templateContent: string, ctx: OrderTemplateContext): string {
  const map: Record<string, string> = {
    'ФИО': ctx.fullName || '______________________',
    'Должность': ctx.position || '______________________',
    'Ставка': ctx.rate !== undefined && ctx.rate !== null && ctx.rate !== '' ? String(ctx.rate) : '____',
    'ДатаПриёма': formatRuDate(ctx.hireDate),
    'ДатаПриема': formatRuDate(ctx.hireDate),
    'НомерПриказа': ctx.number || '____',
    'ДатаПриказа': formatRuDate(ctx.orderDate),
    'ДатаНачала': formatRuDate(ctx.effectiveDate),
    'ДатаОкончания': formatRuDate(ctx.endDate),
    'Основание': ctx.basis || '______________________',
  };

  return templateContent.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (full, key: string) => {
    const trimmed = key.trim();
    return Object.prototype.hasOwnProperty.call(map, trimmed) ? map[trimmed] : full;
  });
}

function escHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function printOrderBlank(order: SchoolOrder): void {
  const win = window.open('', '_blank', 'noopener,noreferrer');
  if (!win) return;

  const employeeName = order.employee
    ? [order.employee.lastName, order.employee.firstName, order.employee.middleName].filter(Boolean).join(' ')
    : null;
  const typeLabel = ORDER_TYPE_META[order.type]?.label ?? order.type;
  const orderDateStr = formatRuDate(order.orderDate);
  const periodStr =
    order.effectiveDate && order.endDate
      ? `${formatRuDate(order.effectiveDate)} — ${formatRuDate(order.endDate)}`
      : order.effectiveDate
        ? `с ${formatRuDate(order.effectiveDate)}`
        : null;

  const bodyHtml = order.content
    ? escHtml(order.content).replace(/\n/g, '<br/>')
    : `<i>Содержание приказа не заполнено.</i>`;

  const html = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8" />
  <title>Приказ №${escHtml(order.number)} — ${escHtml(order.title)}</title>
  <style>
    @page { size: A4; margin: 20mm 18mm 20mm 25mm; }
    body { font-family: "Times New Roman", Georgia, serif; color: #111; line-height: 1.5; font-size: 14pt; margin: 0; padding: 24px; }
    .header { text-align: center; border-bottom: 2px solid #9A3F7C; padding-bottom: 10px; margin-bottom: 22px; }
    .school { font-size: 15pt; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: #1D1B22; }
    .sub { font-size: 10.5pt; color: #57545F; margin-top: 2px; }
    .doc-type { text-align: center; font-size: 16pt; font-weight: 700; letter-spacing: 0.14em; margin: 14px 0 8px; }
    .meta-row { display: flex; justify-content: space-between; font-size: 12.5pt; margin-bottom: 18px; }
    .subject { font-weight: 700; font-size: 13.5pt; margin-bottom: 14px; }
    .meta-box { background: #F5F4F7; border-left: 3px solid #9A3F7C; padding: 10px 14px; margin-bottom: 18px; font-size: 11.5pt; }
    .content { text-align: justify; margin-bottom: 24px; min-height: 140px; }
    .basis { font-size: 12pt; margin-bottom: 28px; }
    .sign-row { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 36px; font-size: 13pt; }
    .sign-line { border-bottom: 1px solid #333; width: 180px; display: inline-block; margin: 0 10px; }
    .status-stamp { display: inline-block; border: 1.5px solid #1E8A5A; color: #1E8A5A; padding: 2px 10px; font-size: 10pt; font-family: sans-serif; border-radius: 4px; text-transform: uppercase; letter-spacing: 0.06em; }
    .status-stamp--draft { border-color: #C46F00; color: #C46F00; }
    .status-stamp--cancelled { border-color: #CC3A2F; color: #CC3A2F; }
    @media print { body { padding: 0; } .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="header">
    <div class="school">НОУ «MEZON SCHOOL»</div>
    <div class="sub">Республика Узбекистан, г. Ташкент</div>
  </div>
  <div class="doc-type">ПРИКАЗ</div>
  <div class="meta-row">
    <span>от <strong>${escHtml(orderDateStr)}</strong></span>
    <span>№ <strong>${escHtml(order.number)}</strong></span>
  </div>
  <div class="subject">${escHtml(order.title)}</div>
  <div class="meta-box">
    <div><strong>Тип приказа:</strong> ${escHtml(typeLabel)}</div>
    ${employeeName ? `<div><strong>Сотрудник:</strong> ${escHtml(employeeName)} (${escHtml(order.employee?.position)})</div>` : ''}
    ${periodStr ? `<div><strong>Срок / дата действия:</strong> ${escHtml(periodStr)}</div>` : ''}
    <div><strong>Статус:</strong> <span class="status-stamp ${order.status === 'DRAFT' ? 'status-stamp--draft' : order.status === 'CANCELLED' ? 'status-stamp--cancelled' : ''}">${escHtml(order.status === 'SIGNED' ? 'Подписан' : order.status === 'CANCELLED' ? 'Отменён' : 'Черновик')}</span></div>
  </div>
  <div class="content">${bodyHtml}</div>
  ${order.basis ? `<div class="basis"><strong>Основание:</strong> ${escHtml(order.basis)}</div>` : ''}
  <div class="sign-row">
    <span>Руководитель организации</span>
    <span><span class="sign-line"></span> ${escHtml(order.signedBy || '_________________')}</span>
  </div>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
}
