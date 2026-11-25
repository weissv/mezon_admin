// Типы для модуля Заявки (Maintenance)
import { z } from 'zod';

// Типы соответствуют schema.prisma

// MaintenanceStatus enum
export type MaintenanceStatus = 
  | 'PENDING'           // Ожидает одобрения (показывается Директору/Завучу)
  | 'APPROVED'          // Одобрена (показывается Завхозу)
  | 'REJECTED'          // Отклонена
  | 'IN_PROGRESS'       // В работе (у Завхоза)
  | 'READY_FOR_PICKUP'  // Готово к выдаче (можно забирать)
  | 'DONE'              // Выполнена
  | 'COMPLETED';        // Завершена (Получена)

// MaintenanceType enum
export type MaintenanceType = 
  | 'REPAIR'    // Ремонт
  | 'ISSUE'     // Выдача
  | 'PURCHASE'; // Покупка

// ItemCategory enum (для заявок на выдачу и покупку)
export type ItemCategory = 
  | 'STATIONERY'  // Канц.товары
  | 'HOUSEHOLD'   // Хоз.товары
  | 'OTHER';      // Прочее

// Маппинг для отображения статусов
export const maintenanceStatusLabels: Record<MaintenanceStatus, string> = {
  PENDING: 'Ожидает одобрения',
  APPROVED: 'Одобрена',
  REJECTED: 'Отклонена',
  IN_PROGRESS: 'В работе',
  READY_FOR_PICKUP: 'Готово к выдаче',
  DONE: 'Выполнено',
  COMPLETED: 'Завершена',
};

export const maintenanceStatusColors: Record<MaintenanceStatus, string> = {
  PENDING: 'bg-tint-orange text-text-warning',
  APPROVED: 'bg-tint-green text-text-success',
  REJECTED: 'bg-tint-red text-text-danger',
  IN_PROGRESS: 'bg-accent/10 text-accent',
  READY_FOR_PICKUP: 'bg-tint-blue text-[var(--text-info)] border border-macos-blue/25',
  DONE: 'bg-fill-tertiary text-text-secondary',
  COMPLETED: 'bg-tint-green text-text-success',
};

// Маппинг для типов заявок
export const maintenanceTypeLabels: Record<MaintenanceType, string> = {
  REPAIR: 'Ремонт',
  ISSUE: 'Выдача',
  PURCHASE: 'Покупка',
};

export const maintenanceTypeColors: Record<MaintenanceType, string> = {
  REPAIR: 'bg-orange-100 text-orange-800 border border-orange-200',
  ISSUE: 'bg-purple-100 text-purple-800 border border-purple-200',
  PURCHASE: 'bg-emerald-100 text-emerald-800 border border-emerald-200',
};

// Маппинг для категорий товаров
export const itemCategoryLabels: Record<ItemCategory, string> = {
  STATIONERY: 'Канц.товары',
  HOUSEHOLD: 'Хоз.товары',
  OTHER: 'Прочее',
};

export const itemCategoryColors: Record<ItemCategory, string> = {
  STATIONERY: 'bg-blue-100 text-blue-800',
  HOUSEHOLD: 'bg-amber-100 text-amber-800',
  OTHER: 'bg-gray-100 text-gray-800',
};

// Функция проверки частичной выдачи
export function isPartiallyFulfilled(request: MaintenanceRequest): boolean {
  if (request.type !== 'ISSUE' || !request.items || request.items.length === 0) return false;
  if (request.status !== 'DONE' && request.status !== 'COMPLETED') return false;
  return request.items.some(
    (item) => item.issuedQuantity != null && item.issuedQuantity < item.quantity
  );
}

// Тип данных позиции (товара) в заявке
export type MaintenanceItem = {
  id: number;
  requestId: number;
  name: string;
  quantity: number;
  issuedQuantity?: number | null; // Фактически выданное количество
  unit: string;
  category: ItemCategory;
  inventoryItemId?: number | null; // Связь с товаром на складе
  inventoryItem?: {
    id: number;
    name: string;
    quantity: number;
    unit: string;
    type?: string;
  } | null;
  createdAt: string;
};

// Тип данных заявки
export type MaintenanceRequest = {
  id: number;
  title: string;
  description?: string | null;
  type: MaintenanceType;
  status: MaintenanceStatus;
  // Позиции заявки (Master-Detail)
  items?: MaintenanceItem[];
  // Связанные данные
  requesterId: number;
  requester?: {
    id: number;
    firstName: string;
    lastName: string;
    position?: string;
    user?: { role: string };
  };
  approvedById?: number | null;
  approvedBy?: {
    id: number;
    firstName: string;
    lastName: string;
  } | null;
  approvedAt?: string | null;
  rejectionReason?: string | null;
  readyForPickupById?: number | null;
  readyForPickupBy?: {
    id: number;
    firstName: string;
    lastName: string;
  } | null;
  readyForPickupAt?: string | null;
  pickupNote?: string | null;
  receivedById?: number | null;
  receivedBy?: {
    id: number;
    firstName: string;
    lastName: string;
  } | null;
  receivedAt?: string | null;
  isUnrepairable?: boolean;
  unrepairableReason?: string | null;
  needsReplacement?: boolean;
  replacementRequestId?: number | null;
  replacementRequest?: {
    id: number;
    title: string;
    type: MaintenanceType;
    status: MaintenanceStatus;
    createdAt?: string;
  } | null;
  parentRepairRequest?: {
    id: number;
    title: string;
    unrepairableReason?: string | null;
  } | null;
  createdAt: string;
  updatedAt: string;
};

// Схема для позиции в форме
const maintenanceItemFormSchema = z.object({
  name: z.string().min(1, 'Наименование товара обязательно'),
  quantity: z.number().positive('Количество должно быть положительным'),
  unit: z.string().min(1, 'Единица измерения обязательна'),
  category: z.enum(['STATIONERY', 'HOUSEHOLD', 'OTHER']),
  inventoryItemId: z.number().int().positive().optional().nullable(), // Связь со складом
});

// Схема валидации для создания заявки
export const createMaintenanceSchema = z.object({
  title: z.string().min(3, 'Наименование обязательно (минимум 3 символа)'),
  description: z.string().optional(),
  type: z.enum(['REPAIR', 'ISSUE', 'PURCHASE']),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'IN_PROGRESS', 'READY_FOR_PICKUP', 'DONE', 'COMPLETED']).optional(), // Добавляем статус для завхоза
  // Массив позиций для заявок типа ISSUE и PURCHASE
  items: z.array(maintenanceItemFormSchema).optional(),
}).superRefine((data, ctx) => {
  // Если тип ISSUE или PURCHASE, то items обязательно должен содержать хотя бы одну позицию
  if (data.type === 'ISSUE' || data.type === 'PURCHASE') {
    if (!data.items || data.items.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: data.type === 'PURCHASE'
          ? 'Для заявки на покупку необходимо добавить хотя бы одну позицию'
          : 'Для заявки на выдачу необходимо добавить хотя бы одну позицию',
        path: ['items'],
      });
    }
  }
  // Для типа REPAIR проверяем, что есть title
  if (data.type === 'REPAIR') {
    if (!data.title || data.title.length < 3) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Для заявки на ремонт необходимо указать тему (минимум 3 символа)',
        path: ['title'],
      });
    }
  }
});

// Схема валидации для обновления заявки
export const updateMaintenanceSchema = z.object({
  title: z.string().min(3, 'Наименование обязательно (минимум 3 символа)').optional(),
  description: z.string().optional(),
  type: z.enum(['REPAIR', 'ISSUE', 'PURCHASE']).optional(),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'IN_PROGRESS', 'READY_FOR_PICKUP', 'DONE', 'COMPLETED']).optional(),
  items: z.array(maintenanceItemFormSchema).optional(),
  rejectionReason: z.string().optional(),
});

export type MaintenanceFormData = z.infer<typeof createMaintenanceSchema>;
export type MaintenanceUpdateData = z.infer<typeof updateMaintenanceSchema>;
export type MaintenanceItemFormData = z.infer<typeof maintenanceItemFormSchema>;

