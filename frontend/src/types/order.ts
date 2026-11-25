// src/types/order.ts
// Типы и метаданные для приказов (SchoolOrder)

export type OrderType =
  | 'HIRE'
  | 'FIRE'
  | 'TRANSFER'
  | 'VACATION'
  | 'SICK_LEAVE'
  | 'BUSINESS_TRIP'
  | 'BONUS'
  | 'DISCIPLINARY'
  | 'GENERAL'
  | 'OTHER';

export type OrderStatus = 'DRAFT' | 'SIGNED' | 'CANCELLED';

export interface OrderMeta {
  newPosition?: string | null;
  newRate?: number | null;
  prevPosition?: string | null;
  prevRate?: number | null;
  amount?: number | null;
  reason?: string | null;
  cancelReason?: string | null;
  cancelledAt?: string | null;
  [key: string]: unknown;
}

export interface OrderEmployeeRef {
  id: number;
  firstName: string;
  lastName: string;
  middleName?: string | null;
  position: string;
  rate: number;
  hireDate?: string;
  fireDate?: string | null;
  status?: string;
}

export interface OrderDocumentRef {
  id: number;
  name: string;
  fileUrl: string;
  category?: string | null;
  fileSize?: number | null;
  fileType?: string | null;
  issueDate?: string | null;
}

export interface SchoolOrder {
  id: number;
  number: string;
  title: string;
  type: OrderType;
  status: OrderStatus;
  orderDate: string;
  effectiveDate?: string | null;
  endDate?: string | null;
  content?: string | null;
  basis?: string | null;
  signedBy?: string | null;
  signedAt?: string | null;
  employeeId?: number | null;
  employee?: OrderEmployeeRef | null;
  documentId?: number | null;
  document?: OrderDocumentRef | null;
  templateId?: number | null;
  template?: { id: number; name: string; content: string } | null;
  createdById?: number | null;
  createdBy?: { id: number; firstName: string; lastName: string } | null;
  meta?: OrderMeta | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrderListStats {
  total: number;
  draft: number;
  signed: number;
  cancelled: number;
  byType: Partial<Record<OrderType, number>>;
}

export interface OrderListResponse {
  items: SchoolOrder[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  stats: OrderListStats;
}

export interface OrderFilters {
  type?: OrderType;
  status?: OrderStatus;
  employeeId?: number;
  from?: string;
  to?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface CreateOrderPayload {
  number?: string;
  title: string;
  type: OrderType;
  status?: 'DRAFT' | 'SIGNED';
  orderDate: string;
  effectiveDate?: string | null;
  endDate?: string | null;
  content?: string | null;
  basis?: string | null;
  signedBy?: string | null;
  signedAt?: string | null;
  employeeId?: number | null;
  templateId?: number | null;
  fileUrl?: string | null;
  fileName?: string | null;
  fileSize?: number | null;
  fileType?: string | null;
  applyToEmployee?: boolean;
  syncAttendance?: boolean;
  meta?: OrderMeta | null;
}

export interface UpdateOrderPayload extends Partial<Omit<CreateOrderPayload, 'status'>> {
  status?: OrderStatus;
  removeScan?: boolean;
}

export const ORDER_TYPE_META: Record<
  OrderType,
  { label: string; shortLabel: string; badgeVariant: 'default' | 'success' | 'warning' | 'danger' | 'purple' | 'neutral' }
> = {
  HIRE: { label: 'О приёме на работу', shortLabel: 'Приём', badgeVariant: 'success' },
  FIRE: { label: 'Об увольнении', shortLabel: 'Увольнение', badgeVariant: 'danger' },
  TRANSFER: { label: 'О переводе / ставке', shortLabel: 'Перевод', badgeVariant: 'purple' },
  VACATION: { label: 'Об отпуске', shortLabel: 'Отпуск', badgeVariant: 'default' },
  SICK_LEAVE: { label: 'Больничный / освобождение', shortLabel: 'Больничный', badgeVariant: 'warning' },
  BUSINESS_TRIP: { label: 'О командировке', shortLabel: 'Командировка', badgeVariant: 'default' },
  BONUS: { label: 'О поощрении / премии', shortLabel: 'Поощрение', badgeVariant: 'success' },
  DISCIPLINARY: { label: 'О взыскании / замечании', shortLabel: 'Взыскание', badgeVariant: 'danger' },
  GENERAL: { label: 'Общий приказ', shortLabel: 'Общий', badgeVariant: 'neutral' },
  OTHER: { label: 'Прочий приказ', shortLabel: 'Прочий', badgeVariant: 'neutral' },
};

export const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; badgeVariant: 'warning' | 'success' | 'neutral' }
> = {
  DRAFT: { label: 'Черновик', badgeVariant: 'warning' },
  SIGNED: { label: 'Подписан', badgeVariant: 'success' },
  CANCELLED: { label: 'Отменён', badgeVariant: 'neutral' },
};

export const ORDER_TYPE_OPTIONS: OrderType[] = [
  'HIRE',
  'FIRE',
  'TRANSFER',
  'VACATION',
  'SICK_LEAVE',
  'BUSINESS_TRIP',
  'BONUS',
  'DISCIPLINARY',
  'GENERAL',
  'OTHER',
];
