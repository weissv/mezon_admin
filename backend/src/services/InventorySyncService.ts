// src/services/InventorySyncService.ts
// Сервис синхронизации между заявками (Maintenance) и складом (Inventory)
import { prisma } from "../prisma";
import { InventoryTransactionType, Prisma } from "@prisma/client";

// Типы для ответов
export interface StockCheckResult {
  available: boolean;
  items: {
    name: string;
    unit: string;
    requested: number;
    inStock: number;
    deficit: number;
    inventoryItemId: number | null;
  }[];
}

export interface DeductionResult {
  success: boolean;
  transactions: {
    inventoryItemId: number;
    itemName: string;
    deducted: number;
    remainingStock: number;
  }[];
  warnings: string[];
}

/**
 * Проверяет наличие товаров на складе для заявки на выдачу (ISSUE).
 * Возвращает информацию о доступности каждой позиции.
 */
export async function checkStockAvailability(requestId: number): Promise<StockCheckResult> {
  const request = await prisma.maintenanceRequest.findUnique({
    where: { id: requestId },
    include: { items: true },
  });

  if (!request || request.type !== "ISSUE") {
    return { available: true, items: [] };
  }

  const result: StockCheckResult = { available: true, items: [] };

  for (const item of request.items) {
    // Если позиция уже привязана к конкретному товару на складе
    let inventoryItem = item.inventoryItemId
      ? await prisma.inventoryItem.findUnique({ where: { id: item.inventoryItemId } })
      : null;

    // Иначе ищем по имени и единице измерения
    if (!inventoryItem) {
      inventoryItem = await prisma.inventoryItem.findFirst({
        where: {
          name: { equals: item.name, mode: "insensitive" },
          unit: { equals: item.unit, mode: "insensitive" },
        },
      });
    }

    const inStock = inventoryItem?.quantity ?? 0;
    const deficit = Math.max(item.quantity - inStock, 0);

    if (deficit > 0) {
      result.available = false;
    }

    result.items.push({
      name: item.name,
      unit: item.unit,
      requested: item.quantity,
      inStock,
      deficit,
      inventoryItemId: inventoryItem?.id ?? null,
    });
  }

  return result;
}

/**
 * Списывает товары со склада при выполнении заявки на выдачу (DONE).
 * Выполняется в транзакции Prisma для атомарности.
 * 
 * Логика:
 * - Для каждой позиции заявки ищет товар на складе
 * - Если товар найден — списывает запрошенное количество
 * - Если товара недостаточно — списывает всё что есть (частичная выдача)
 * - Создаёт запись InventoryTransaction для каждого списания
 * - Обновляет issuedQuantity в MaintenanceItem
 */
export async function deductStockForRequest(
  requestId: number,
  performedById: number,
  customIssuedItems?: Array<{ itemId: number; issuedQuantity: number }>
): Promise<DeductionResult> {
  const request = await prisma.maintenanceRequest.findUnique({
    where: { id: requestId },
    include: { items: true },
  });

  if (!request || request.type !== "ISSUE") {
    return { success: true, transactions: [], warnings: ["Заявка не является заявкой на выдачу"] };
  }

  const result: DeductionResult = { success: true, transactions: [], warnings: [] };

  await prisma.$transaction(async (tx) => {
    for (const item of request.items) {
      // Ищем товар на складе
      let inventoryItem = item.inventoryItemId
        ? await tx.inventoryItem.findUnique({ where: { id: item.inventoryItemId } })
        : null;

      if (!inventoryItem) {
        inventoryItem = await tx.inventoryItem.findFirst({
          where: {
            name: { equals: item.name, mode: "insensitive" },
            unit: { equals: item.unit, mode: "insensitive" },
          },
        });
      }

      if (!inventoryItem) {
        result.warnings.push(`Товар "${item.name}" (${item.unit}) не найден на складе`);
        // Обновляем issuedQuantity = 0 для этой позиции
        await tx.maintenanceItem.update({
          where: { id: item.id },
          data: { issuedQuantity: 0, inventoryItemId: null },
        });
        continue;
      }

      const quantityBefore = inventoryItem.quantity;
      const alreadyIssued = item.issuedQuantity ?? 0;
      
      // Определяем желаемое итоговое количество к выдаче
      let targetQuantity = item.quantity;
      if (customIssuedItems && Array.isArray(customIssuedItems)) {
        const customEntry = customIssuedItems.find((c) => c.itemId === item.id);
        if (customEntry !== undefined) {
          targetQuantity = Math.max(0, Number(customEntry.issuedQuantity));
        }
      }

      // Сценарий 1: Уже выдано ровно столько, сколько требуется
      if (targetQuantity === alreadyIssued) {
        // Товар уже выдан в требуемом объеме ранее.
        // Не списываем повторно и не создаем дублирующих записей в журнале движений!
        result.transactions.push({
          inventoryItemId: inventoryItem.id,
          itemName: item.name,
          deducted: 0,
          remainingStock: quantityBefore,
        });
        continue;
      }

      // Сценарий 2: Нужно довыдать со склада (targetQuantity > alreadyIssued)
      if (targetQuantity > alreadyIssued) {
        const deltaNeeded = targetQuantity - alreadyIssued;
        const actualDeduction = Math.min(deltaNeeded, quantityBefore);
        const quantityAfter = quantityBefore - actualDeduction;
        const newIssuedTotal = alreadyIssued + actualDeduction;

        if (actualDeduction < deltaNeeded) {
          result.warnings.push(
            `Товар "${item.name}": требуется довыдать ${deltaNeeded} ${item.unit}, ` +
            `на складе ${quantityBefore} ${item.unit}, фактически выдано ${actualDeduction} ${item.unit}`
          );
        }

        // Обновляем остаток на складе только если что-то списали
        if (actualDeduction > 0) {
          await tx.inventoryItem.update({
            where: { id: inventoryItem.id },
            data: { quantity: quantityAfter },
          });

          // Создаём запись в журнале операций с понятным основанием
          const reasonText = alreadyIssued > 0
            ? `Довыдача по заявке #${requestId}: ${request.title} (+${actualDeduction} к ранее выданным ${alreadyIssued} ${item.unit})`
            : (newIssuedTotal < item.quantity
              ? `Выдача по заявке #${requestId}: ${request.title} (Частично: ${newIssuedTotal} из ${item.quantity} ${item.unit})`
              : `Выдача по заявке #${requestId}: ${request.title}`);

          await tx.inventoryTransaction.create({
            data: {
              inventoryItemId: inventoryItem.id,
              type: "OUT",
              quantity: actualDeduction,
              quantityBefore,
              quantityAfter,
              reason: reasonText,
              maintenanceRequestId: requestId,
              performedById,
            },
          });
        }

        // Обновляем позицию заявки: фактически выданное количество
        await tx.maintenanceItem.update({
          where: { id: item.id },
          data: {
            inventoryItemId: inventoryItem.id,
            issuedQuantity: newIssuedTotal,
          },
        });

        result.transactions.push({
          inventoryItemId: inventoryItem.id,
          itemName: item.name,
          deducted: actualDeduction,
          remainingStock: actualDeduction > 0 ? quantityAfter : quantityBefore,
        });
        continue;
      }

      // Сценарий 3: Уменьшение выданного количества (targetQuantity < alreadyIssued)
      if (targetQuantity < alreadyIssued) {
        const returnDelta = alreadyIssued - targetQuantity;
        const quantityAfter = quantityBefore + returnDelta;

        await tx.inventoryItem.update({
          where: { id: inventoryItem.id },
          data: { quantity: quantityAfter },
        });

        await tx.inventoryTransaction.create({
          data: {
            inventoryItemId: inventoryItem.id,
            type: "IN",
            quantity: returnDelta,
            quantityBefore,
            quantityAfter,
            reason: `Корректировка выдачи по заявке #${requestId}: возврат ${returnDelta} ${item.unit} на склад`,
            maintenanceRequestId: requestId,
            performedById,
          },
        });

        await tx.maintenanceItem.update({
          where: { id: item.id },
          data: {
            inventoryItemId: inventoryItem.id,
            issuedQuantity: targetQuantity,
          },
        });

        result.transactions.push({
          inventoryItemId: inventoryItem.id,
          itemName: item.name,
          deducted: -returnDelta,
          remainingStock: quantityAfter,
        });
        continue;
      }
    }
  });

  return result;
}

/**
 * Возвращает товар на склад при отмене выполненной заявки.
 * Используется когда заявка переводится обратно из DONE в другой статус.
 */
export async function reverseStockForRequest(
  requestId: number,
  performedById: number
): Promise<void> {
  const request = await prisma.maintenanceRequest.findUnique({
    where: { id: requestId },
    include: { items: true },
  });

  if (!request || request.type !== "ISSUE") return;

  await prisma.$transaction(async (tx) => {
    for (const item of request.items) {
      if (!item.inventoryItemId || !item.issuedQuantity || item.issuedQuantity <= 0) continue;

      const inventoryItem = await tx.inventoryItem.findUnique({
        where: { id: item.inventoryItemId },
      });

      if (!inventoryItem) continue;

      const quantityBefore = inventoryItem.quantity;
      const quantityAfter = quantityBefore + item.issuedQuantity;

      // Возвращаем товар на склад
      await tx.inventoryItem.update({
        where: { id: inventoryItem.id },
        data: { quantity: quantityAfter },
      });

      // Фиксируем возврат в журнале
      await tx.inventoryTransaction.create({
        data: {
          inventoryItemId: inventoryItem.id,
          type: "IN",
          quantity: item.issuedQuantity,
          quantityBefore,
          quantityAfter,
          reason: `Возврат по заявке #${requestId}: ${request.title} (отмена выполнения)`,
          maintenanceRequestId: requestId,
          performedById,
        },
      });

      // Сбрасываем issuedQuantity
      await tx.maintenanceItem.update({
        where: { id: item.id },
        data: { issuedQuantity: null },
      });
    }
  });
}

/**
 * Проводит выполненную заявку на покупку (PURCHASE) через склад:
 * 1. Создаёт связанный заказ на закупку (PurchaseOrder со статусом RECEIVED)
 * 2. Для каждой позиции находит/создаёт складской товар и фиксирует ПРИХОД на склад (IN)
 * 3. Сразу же фиксирует АВТОМАТИЧЕСКУЮ ВЫДАЧУ заявителю (OUT) — остаток на складе не задерживается
 */
export async function fulfillPurchaseRequestThroughWarehouse(
  requestId: number,
  performedById: number,
  customIssuedItems?: Array<{ itemId: number; issuedQuantity: number }>
): Promise<DeductionResult> {
  const request = await prisma.maintenanceRequest.findUnique({
    where: { id: requestId },
    include: {
      items: true,
      requester: {
        select: { id: true, firstName: true, lastName: true, position: true },
      },
    },
  });

  if (!request || request.type !== "PURCHASE") {
    return { success: true, transactions: [], warnings: ["Заявка не является заявкой на покупку"] };
  }

  // Защита от повторного проведения через склад
  const existingTxCount = await prisma.inventoryTransaction.count({
    where: { maintenanceRequestId: requestId },
  });
  if (existingTxCount > 0) {
    return { success: true, transactions: [], warnings: [] };
  }

  const requesterName = request.requester
    ? `${request.requester.lastName} ${request.requester.firstName}`.trim()
    : `Сотрудник #${request.requesterId}`;

  const result: DeductionResult = { success: true, transactions: [], warnings: [] };

  await prisma.$transaction(async (tx) => {
    const now = new Date();
    const prefix = `PO-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}`;
    const lastOrder = await tx.purchaseOrder.findFirst({
      where: { orderNumber: { startsWith: prefix } },
      orderBy: { orderNumber: "desc" },
      select: { orderNumber: true },
    });
    let seq = 1;
    if (lastOrder) {
      const parts = lastOrder.orderNumber.split("-");
      const lastSeq = parseInt(parts[parts.length - 1], 10);
      if (!isNaN(lastSeq)) seq = lastSeq + 1;
    }
    const orderNumber = `${prefix}-${String(seq).padStart(4, "0")}`;

    const po = await tx.purchaseOrder.create({
      data: {
        orderNumber,
        type: "OPERATIONAL",
        status: "RECEIVED",
        title: request.title,
        description: request.description || `Закупка по заявке #${request.id} (заявитель: ${requesterName})`,
        priority: 0,
        orderDate: request.createdAt || now,
        actualDeliveryDate: now,
        totalAmount: 0,
        createdById: request.requesterId,
        approvedById: request.approvedById || performedById,
        approvedAt: request.approvedAt || now,
        receivedById: performedById,
        receivedAt: now,
        receiveNote: `Приход на склад и автоматическая выдача заявителю (${requesterName}) по заявке #${request.id}`,
      },
    });

    for (const item of request.items) {
      const customEntry = customIssuedItems?.find((c) => c.itemId === item.id);
      const qty = customEntry !== undefined ? Math.max(0, Number(customEntry.issuedQuantity)) : item.quantity;

      if (qty <= 0) {
        await tx.maintenanceItem.update({
          where: { id: item.id },
          data: { issuedQuantity: 0 },
        });
        continue;
      }

      let inventoryItem = item.inventoryItemId
        ? await tx.inventoryItem.findUnique({ where: { id: item.inventoryItemId } })
        : null;

      if (!inventoryItem) {
        inventoryItem = await tx.inventoryItem.findFirst({
          where: {
            name: { equals: item.name.trim(), mode: "insensitive" },
            unit: { equals: item.unit.trim(), mode: "insensitive" },
          },
        });
      }

      if (!inventoryItem) {
        inventoryItem = await tx.inventoryItem.findFirst({
          where: {
            name: { equals: item.name.trim(), mode: "insensitive" },
          },
        });
      }

      if (!inventoryItem) {
        const invType =
          item.category === "STATIONERY"
            ? "STATIONERY"
            : item.category === "HOUSEHOLD"
              ? "HOUSEHOLD"
              : "OTHER";
        inventoryItem = await tx.inventoryItem.create({
          data: {
            name: item.name.trim(),
            quantity: 0,
            unit: item.unit || "шт",
            type: invType,
          },
        });
      }

      const baseQty = inventoryItem.quantity;
      const afterInQty = baseQty + qty;

      await tx.maintenanceItem.update({
        where: { id: item.id },
        data: {
          inventoryItemId: inventoryItem.id,
          issuedQuantity: qty,
        },
      });

      await tx.purchaseOrderItem.create({
        data: {
          orderId: po.id,
          inventoryItemId: inventoryItem.id,
          name: item.name.trim(),
          quantity: item.quantity,
          receivedQuantity: qty,
          unit: item.unit || inventoryItem.unit,
          price: 0,
          totalPrice: 0,
        },
      });

      // 1. Фиксируем приход закупки на склад (IN)
      await tx.inventoryTransaction.create({
        data: {
          inventoryItemId: inventoryItem.id,
          type: "IN",
          quantity: qty,
          quantityBefore: baseQty,
          quantityAfter: afterInQty,
          reason: `Приход на склад по закупке ${orderNumber} (заявка #${requestId}): ${request.title}`,
          maintenanceRequestId: requestId,
          purchaseOrderId: po.id,
          performedById,
        },
      });

      // 2. Сразу автоматически выдаём со склада заявителю (OUT)
      await tx.inventoryTransaction.create({
        data: {
          inventoryItemId: inventoryItem.id,
          type: "OUT",
          quantity: qty,
          quantityBefore: afterInQty,
          quantityAfter: baseQty,
          reason: `Автоматическая выдача заявителю (${requesterName}) по закупке ${orderNumber} (заявка #${requestId}): ${request.title}`,
          maintenanceRequestId: requestId,
          purchaseOrderId: po.id,
          performedById,
        },
      });

      result.transactions.push({
        inventoryItemId: inventoryItem.id,
        itemName: inventoryItem.name,
        deducted: qty,
        remainingStock: baseQty,
      });
    }
  });

  return result;
}

/**
 * Создаёт транзакцию прихода при добавлении товара на склад.
 */
export async function createIncomingTransaction(
  inventoryItemId: number,
  quantity: number,
  performedById?: number,
  reason?: string
): Promise<void> {
  await prisma.inventoryTransaction.create({
    data: {
      inventoryItemId,
      type: "IN",
      quantity,
      quantityBefore: 0,
      quantityAfter: quantity,
      reason: reason || "Первичное добавление на склад",
      performedById: performedById || null,
    },
  });
}

/**
 * Создаёт транзакцию корректировки при ручном изменении количества.
 */
export async function createAdjustmentTransaction(
  inventoryItemId: number,
  oldQuantity: number,
  newQuantity: number,
  performedById?: number,
  reason?: string
): Promise<void> {
  const diff = newQuantity - oldQuantity;
  if (diff === 0) return;

  await prisma.inventoryTransaction.create({
    data: {
      inventoryItemId,
      type: diff > 0 ? "IN" : "ADJUSTMENT",
      quantity: Math.abs(diff),
      quantityBefore: oldQuantity,
      quantityAfter: newQuantity,
      reason: reason || `Ручная корректировка: ${oldQuantity} → ${newQuantity}`,
      performedById: performedById || null,
    },
  });
}

/**
 * Создаёт транзакцию списания (например, при удалении товара или просрочке).
 */
export async function createWriteOffTransaction(
  inventoryItemId: number,
  quantity: number,
  quantityBefore: number,
  performedById?: number,
  reason?: string
): Promise<void> {
  await prisma.inventoryTransaction.create({
    data: {
      inventoryItemId,
      type: "WRITE_OFF",
      quantity,
      quantityBefore,
      quantityAfter: quantityBefore - quantity,
      reason: reason || "Списание",
      performedById: performedById || null,
    },
  });
}

/**
 * Получает историю движений по конкретному товару.
 */
export async function getItemTransactions(inventoryItemId: number, limit = 50) {
  return prisma.inventoryTransaction.findMany({
    where: { inventoryItemId },
    include: {
      maintenanceRequest: {
        select: {
          id: true,
          title: true,
          type: true,
          requester: {
            select: { id: true, firstName: true, lastName: true, middleName: true, position: true },
          },
        },
      },
      purchaseOrder: {
        select: {
          id: true,
          orderNumber: true,
          title: true,
          type: true,
          createdBy: {
            select: { id: true, firstName: true, lastName: true, middleName: true, position: true },
          },
        },
      },
      performedBy: {
        select: { id: true, firstName: true, lastName: true, middleName: true, position: true },
      },
    },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
}

/**
 * Получает все транзакции с фильтрацией.
 */
export async function getTransactions(filters?: {
  type?: InventoryTransactionType;
  startDate?: Date;
  endDate?: Date;
  inventoryItemId?: number;
  maintenanceRequestId?: number;
  limit?: number;
}) {
  const where: Prisma.InventoryTransactionWhereInput = {};

  if (filters?.type) where.type = filters.type;
  if (filters?.inventoryItemId) where.inventoryItemId = filters.inventoryItemId;
  if (filters?.maintenanceRequestId) where.maintenanceRequestId = filters.maintenanceRequestId;
  if (filters?.startDate || filters?.endDate) {
    where.createdAt = {};
    if (filters?.startDate) where.createdAt.gte = filters.startDate;
    if (filters?.endDate) where.createdAt.lte = filters.endDate;
  }

  return prisma.inventoryTransaction.findMany({
    where,
    include: {
      inventoryItem: {
        select: { id: true, name: true, unit: true, type: true },
      },
      maintenanceRequest: {
        select: {
          id: true,
          title: true,
          type: true,
          requester: {
            select: { id: true, firstName: true, lastName: true, middleName: true, position: true },
          },
        },
      },
      purchaseOrder: {
        select: {
          id: true,
          orderNumber: true,
          title: true,
          type: true,
          createdBy: {
            select: { id: true, firstName: true, lastName: true, middleName: true, position: true },
          },
        },
      },
      performedBy: {
        select: { id: true, firstName: true, lastName: true, middleName: true, position: true },
      },
    },
    orderBy: { createdAt: "desc" },
    take: filters?.limit || 100,
  });
}

/**
 * Получает товары с низким остатком (ниже minQuantity).
 */
export async function getLowStockItems() {
  // Prisma не поддерживает сравнение колонок напрямую, используем raw query
  const items = await prisma.$queryRaw`
    SELECT * FROM "InventoryItem" 
    WHERE "quantity" <= "minQuantity" AND "minQuantity" > 0
    ORDER BY ("quantity" - "minQuantity") ASC
  `;
  return items;
}
