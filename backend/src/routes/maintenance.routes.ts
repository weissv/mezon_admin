// src/routes/maintenance.routes.ts
import { Router } from "express";
import { prisma } from "../prisma";
import { checkRole } from "../middleware/checkRole";
const router = Router();
import { validate } from "../middleware/validate";
import { 
  createMaintenanceSchema, 
  updateMaintenanceSchema, 
  fulfillMaintenanceSchema,
  returnToProgressMaintenanceSchema,
  unrepairableMaintenanceSchema,
  recreateReplacementMaintenanceSchema,
} from "../schemas/maintenance.schema";
import { notifyRole, sendTelegramMessage } from "../services/TelegramService";
import {
  checkStockAvailability,
  deductStockForRequest,
  fulfillPurchaseRequestThroughWarehouse,
  reverseStockForRequest,
} from "../services/InventorySyncService";

// Helper for mapping inventory type to maintenance item category
function mapInventoryTypeToCategory(type?: string): "STATIONERY" | "HOUSEHOLD" | "OTHER" {
  if (type === "STATIONERY") return "STATIONERY";
  if (type === "HOUSEHOLD") return "HOUSEHOLD";
  return "OTHER";
}

async function recordMaintenanceAudit(userId: number, action: string, details: Record<string, any>) {
  try {
    await prisma.actionLog.create({
      data: {
        userId,
        action,
        details,
      },
    });
  } catch (error) {
    console.warn("Maintenance ActionLog error:", error);
  }
}

type ReplacementCreateOptions = {
  reason: string;
  replacementTitle?: string;
  replacementQuantity?: number;
  replacementUnit?: string;
  replacementCategory?: "STATIONERY" | "HOUSEHOLD" | "OTHER";
  replacementNote?: string;
};

async function createReplacementRequestTx(
  tx: any,
  sourceRequest: { id: number; title: string; requesterId: number; requester: { firstName: string; lastName: string } },
  actingUser: { role: string; employeeId: number },
  options: ReplacementCreateOptions
) {
  const autoApproveReplacement = ["DEVELOPER", "DIRECTOR", "DEPUTY"].includes(actingUser.role);
  const itemTitle = (options.replacementTitle && String(options.replacementTitle).trim()) || sourceRequest.title;
  const itemQty = options.replacementQuantity && Number(options.replacementQuantity) > 0 ? Number(options.replacementQuantity) : 1;
  const itemUnit = (options.replacementUnit && String(options.replacementUnit).trim()) || "шт";
  const itemCat = options.replacementCategory || "OTHER";
  const requesterFullName = `${sourceRequest.requester.lastName} ${sourceRequest.requester.firstName}`.trim();

  return tx.maintenanceRequest.create({
    data: {
      title: `Замена (не подлежит ремонту): ${itemTitle}`,
      description:
        `Требуется замена на новое по заявке на ремонт #${sourceRequest.id} (${sourceRequest.title}).\n` +
        `Заявитель: ${requesterFullName}.\n` +
        `Обоснование завхоза: ${options.reason}` +
        (options.replacementNote ? `\nКомментарий: ${String(options.replacementNote).trim()}` : ""),
      type: "PURCHASE",
      status: autoApproveReplacement ? "APPROVED" : "PENDING",
      requesterId: sourceRequest.requesterId,
      approvedById: autoApproveReplacement ? actingUser.employeeId : null,
      approvedAt: autoApproveReplacement ? new Date() : null,
      items: {
        create: [
          {
            name: itemTitle,
            quantity: itemQty,
            unit: itemUnit,
            category: itemCat,
          },
        ],
      },
    },
    include: {
      requester: true,
      items: true,
    },
  });
}

// GET /api/maintenance - получить заявки с учетом роли
router.get("/", checkRole(["DEVELOPER", "DIRECTOR", "DEPUTY", "ADMIN", "TEACHER", "ZAVHOZ", "ACCOUNTANT"]), async (req, res) => {
  const user = req.user!;
  const userRole = user.role;

  // Заранее загружаем связи «ремонт -> заявка на замену», чтобы гарантировать
  // видимость замен для руководства и отображать актуальный статус связки.
  const replacementLinks = await prisma.maintenanceRequest.findMany({
    where: { replacementRequestId: { not: null } },
    select: {
      id: true,
      title: true,
      unrepairableReason: true,
      replacementRequestId: true,
    },
  });

  const linkedReplacementIds = replacementLinks
    .map((l) => l.replacementRequestId)
    .filter((v): v is number => typeof v === "number");

  const parentByReplacementId = new Map<number, { id: number; title: string; unrepairableReason: string | null }>();
  for (const link of replacementLinks) {
    if (link.replacementRequestId) {
      parentByReplacementId.set(link.replacementRequestId, {
        id: link.id,
        title: link.title,
        unrepairableReason: link.unrepairableReason,
      });
    }
  }

  let whereClause: any = {};

  // DEVELOPER видит всё
  if (userRole === "DEVELOPER") {
    whereClause = {};
  }
  // ZAVHOZ видит все заявки (включая PENDING)
  else if (userRole === "ZAVHOZ") {
    whereClause = {};
  }
  // DIRECTOR (включая Саидова Санжархона) видит все заявки от НЕ-учителей + все свои + закупки после одобрения + ВСЕ заявки на замену по актам неремонтопригодности
  else if (userRole === "DIRECTOR" || user.id === 45) {
    whereClause = {
      OR: [
        {
          requester: {
            user: {
              role: { not: "TEACHER" }
            }
          }
        },
        { requesterId: user.employeeId },
        {
          type: "PURCHASE",
          status: { in: ["APPROVED", "IN_PROGRESS", "DONE", "COMPLETED"] }
        },
        ...(linkedReplacementIds.length > 0 ? [{ id: { in: linkedReplacementIds } }] : []),
      ]
    };
  }
  // DEPUTY (Завуч) видит PENDING и неремонтопригодные заявки учителей + все свои заявки + связанные замены
  else if (userRole === "DEPUTY") {
    whereClause = {
      OR: [
        {
          status: "PENDING",
          requester: {
            user: {
              role: "TEACHER"
            }
          }
        },
        {
          isUnrepairable: true,
          requester: {
            user: {
              role: "TEACHER"
            }
          }
        },
        { requesterId: user.employeeId },
        ...(linkedReplacementIds.length > 0 ? [{ id: { in: linkedReplacementIds } }] : []),
      ]
    };
  }
  // TEACHER видит только свои заявки
  else if (userRole === "TEACHER") {
    whereClause = {
      requesterId: user.employeeId
    };
  }
  // ADMIN видит все
  else if (userRole === "ADMIN") {
    whereClause = {};
  }
  // Все остальные (включая ACCOUNTANT) видят только свои заявки
  else {
    whereClause = {
      requesterId: user.employeeId
    };
  }

  const items = await prisma.maintenanceRequest.findMany({
    where: whereClause,
    include: { 
      requester: {
        include: {
          user: {
            select: { role: true }
          }
        }
      },
      approvedBy: {
        select: { id: true, firstName: true, lastName: true }
      },
      receivedBy: {
        select: { id: true, firstName: true, lastName: true }
      },
      items: {
        include: {
          inventoryItem: {
            select: { id: true, name: true, quantity: true, unit: true, type: true }
          }
        }
      }
    },
    orderBy: { createdAt: "desc" },
  });

  // Пакетно подгружаем фактический статус связанных заявок на замену (чтобы выявить удалённые/скрытые)
  const visibleReplacementIds = Array.from(
    new Set(
      items
        .map((item) => item.replacementRequestId)
        .filter((v): v is number => typeof v === "number")
    )
  );
  const replacementSummaryMap = new Map<number, { id: number; title: string; type: string; status: string; createdAt: Date }>();
  if (visibleReplacementIds.length > 0) {
    const replacements = await prisma.maintenanceRequest.findMany({
      where: { id: { in: visibleReplacementIds } },
      select: { id: true, title: true, type: true, status: true, createdAt: true },
    });
    for (const r of replacements) {
      replacementSummaryMap.set(r.id, r);
    }
  }

  const enriched = items.map((item) => ({
    ...item,
    replacementRequest: item.replacementRequestId
      ? replacementSummaryMap.get(item.replacementRequestId) ?? null
      : null,
    parentRepairRequest: parentByReplacementId.get(item.id) ?? null,
  }));

  res.json(enriched);
});

router.post("/", checkRole(["DEVELOPER", "DIRECTOR", "DEPUTY", "ADMIN", "TEACHER", "ZAVHOZ", "ACCOUNTANT"]), validate(createMaintenanceSchema), async (req, res) => {
  const { items, ...data } = req.body;
  const user = req.user!;

  // Для заявок на выдачу (ISSUE) проверяем, что ни один выбранный товар не имеет нулевой остаток
  if (data.type === "ISSUE" && items && items.length > 0) {
    for (const item of items) {
      if (item.inventoryItemId) {
        const invItem = await prisma.inventoryItem.findUnique({ where: { id: item.inventoryItemId } });
        if (!invItem || invItem.quantity <= 0) {
          return res.status(400).json({
            message: `Товар "${invItem?.name || item.name}" отсутствует на складе (остаток 0). Пожалуйста, оформите заявку на покупку.`,
          });
        }
      }
    }
  }

  // Обрабатываем позиции: если передан inventoryItemId, берем канонические данные со склада
  let processedItems: Array<{ name: string; quantity: number; unit: string; category: "STATIONERY" | "HOUSEHOLD" | "OTHER"; inventoryItemId?: number | null }> = [];
  if (items && items.length > 0) {
    processedItems = await Promise.all(
      items.map(async (item: { name: string; quantity: number; unit: string; category: string; inventoryItemId?: number }) => {
        if (item.inventoryItemId) {
          const invItem = await prisma.inventoryItem.findUnique({ where: { id: item.inventoryItemId } });
          if (invItem) {
            return {
              name: invItem.name,
              quantity: item.quantity,
              unit: invItem.unit,
              category: mapInventoryTypeToCategory(invItem.type),
              inventoryItemId: invItem.id,
            };
          }
        }
        return {
          name: item.name,
          quantity: item.quantity,
          unit: item.unit,
          category: (item.category as any) || "OTHER",
          inventoryItemId: item.inventoryItemId || null,
        };
      })
    );
  }
  
  const created = await prisma.maintenanceRequest.create({
    data: { 
      ...data, 
      requesterId: user.employeeId,
      status: "PENDING", // Все новые заявки начинаются с PENDING
      // Nested write для создания позиций с привязкой к складу
      items: processedItems.length > 0 ? {
        create: processedItems
      } : undefined
    },
    include: {
      requester: true,
      items: {
        include: {
          inventoryItem: {
            select: { id: true, name: true, quantity: true, unit: true }
          }
        }
      }
    }
  });

  // 📱 Telegram уведомление о новой заявке
  try {
    const requesterName = `${created.requester.firstName} ${created.requester.lastName}`;
    const requestTitle = created.title || `Заявка #${created.id}`;
    const typeLabel = created.type === "PURCHASE" ? "на покупку" : created.type === "ISSUE" ? "на выдачу ТМЦ" : "на ремонт";
    const typeIcon = created.type === "PURCHASE" ? "🛒" : created.type === "ISSUE" ? "📦" : "🔧";
    
    if (user.role === 'TEACHER') {
      // Учитель -> уведомляем Завуча (DEPUTY)
      await notifyRole('DEPUTY', 
        `${typeIcon} <b>Новая заявка ${typeLabel} от учителя</b>\n\n` +
        `👤 От: ${requesterName}\n` +
        `📝 Тема: ${requestTitle}\n` +
        `🔢 ID заявки: #${created.id}`
      );
    } else {
      // Не учитель -> уведомляем Директора
      await notifyRole('DIRECTOR', 
        `${typeIcon} <b>Новая заявка ${typeLabel}</b>\n\n` +
        `👤 От: ${requesterName} (${user.role})\n` +
        `📝 Тема: ${requestTitle}\n` +
        `🔢 ID заявки: #${created.id}`
      );
    }
  } catch (error) {
    console.error('Ошибка отправки Telegram уведомления:', error);
  }

  res.status(201).json(created);
});

router.put("/:id", checkRole(["DEVELOPER", "DIRECTOR", "DEPUTY", "ADMIN", "TEACHER", "ZAVHOZ"]), validate(updateMaintenanceSchema), async (req, res) => {
  const id = Number(req.params.id);
  const user = req.user!;
  
  // Проверяем права на редактирование
  const request = await prisma.maintenanceRequest.findUnique({
    where: { id },
    include: {
      items: true,
      requester: {
        include: {
          user: { select: { role: true } }
        }
      }
    }
  });
  
  if (!request) {
    return res.status(404).json({ message: "Заявка не найдена" });
  }
  
  // Учитель не может редактировать одобренную, выполненную или завершенную заявку
  if (user.role === "TEACHER" && (request.status === "APPROVED" || request.status === "DONE" || request.status === "COMPLETED")) {
    return res.status(403).json({ message: "Нельзя редактировать согласованную или выполненную заявку" });
  }
  
  // Завхоз, Директор, Завуч, Админ и Разработчик имеют право редактировать заявки
  // (исправлять позиции, удалять, добавлять новые со склада или вручную, менять количество и статус)
  
  const { items, ...updateData } = req.body;
  const previousStatus = request.status;
  const newStatus = updateData.status;
  const effectiveType = updateData.type || request.type;
  const returnStock = Boolean(updateData.returnStock);
  delete updateData.returnStock;

  if (request.isUnrepairable && (newStatus === "DONE" || newStatus === "COMPLETED")) {
    return res.status(400).json({
      message: "Нельзя перевести в статус «Выполнено/Завершено» заявку, отмеченную как «Ремонту не подлежит»",
    });
  }

  // Проверка позиций при обновлении:
  if (effectiveType === "ISSUE" && items && items.length > 0) {
    // Собираем ID товаров, которые уже были привязаны к этой заявке
    const existingItemInventoryIds = new Set(
      request.items.map((i) => i.inventoryItemId).filter(Boolean)
    );

    for (const item of items) {
      // Проверяем наличие на складе ТОЛЬКО для вновь добавляемых товаров со склада.
      // Позиции, которые уже присутствовали в этой заявке (и тем более уже выданы),
      // не блокируют сохранение при остатке 0!
      if (item.inventoryItemId && !existingItemInventoryIds.has(item.inventoryItemId)) {
        const invItem = await prisma.inventoryItem.findUnique({ where: { id: item.inventoryItemId } });
        if (!invItem || invItem.quantity <= 0) {
          return res.status(400).json({
            message: `Товар "${invItem?.name || item.name}" отсутствует на складе (остаток 0). Пожалуйста, оформите заявку на покупку.`,
          });
        }
      }
    }
  }
  
  // Проверка: если переход в DONE для ISSUE — проверяем остатки на складе
  if (newStatus === "DONE" && previousStatus !== "DONE" && request.type === "ISSUE") {
    const stockCheck = await checkStockAvailability(id);
    if (!stockCheck.available) {
      const deficits = stockCheck.items
        .filter(i => i.deficit > 0)
        .map(i => `${i.name}: запрошено ${i.requested} ${i.unit}, на складе ${i.inStock} ${i.unit}`)
        .join("; ");
      // Не блокируем, но предупреждаем (частичная выдача допустима)
      console.warn(`Недостаточно товаров на складе для заявки #${id}: ${deficits}`);
    }
  }
  
  // Если заявка была выполнена (DONE или COMPLETED) и переводится обратно:
  const wasCompleted = previousStatus === "DONE" || previousStatus === "COMPLETED";
  const isLeavingCompleted = wasCompleted && newStatus && newStatus !== "DONE" && newStatus !== "COMPLETED";

  if (isLeavingCompleted) {
    // Сбрасываем факт подтверждения получения
    updateData.receivedById = null;
    updateData.receivedAt = null;

    // Возвращаем товары на баланс склада ТОЛЬКО если явно запрошен физический возврат
    if (returnStock && request.type === "ISSUE") {
      await reverseStockForRequest(id, user.employeeId);
    }
  }

  // Обрабатываем позиции при обновлении с сохранением выданного количества
  const existingItemMap = new Map(
    request.items.map((i) => [i.inventoryItemId ? `inv_${i.inventoryItemId}` : `name_${i.name}`, i])
  );

  let processedItems: Array<{ 
    name: string; 
    quantity: number; 
    unit: string; 
    category: "STATIONERY" | "HOUSEHOLD" | "OTHER"; 
    inventoryItemId?: number | null;
    issuedQuantity?: number | null;
  }> | undefined = undefined;

  if (items && Array.isArray(items)) {
    processedItems = await Promise.all(
      items.map(async (item: { name: string; quantity: number; unit: string; category: string; inventoryItemId?: number }) => {
        const prev = existingItemMap.get(item.inventoryItemId ? `inv_${item.inventoryItemId}` : `name_${item.name}`);
        const existingIssued = returnStock ? null : (prev ? prev.issuedQuantity : null);

        if (item.inventoryItemId) {
          const invItem = await prisma.inventoryItem.findUnique({ where: { id: item.inventoryItemId } });
          if (invItem) {
            return {
              name: invItem.name,
              quantity: item.quantity,
              unit: invItem.unit,
              category: mapInventoryTypeToCategory(invItem.type),
              inventoryItemId: invItem.id,
              issuedQuantity: existingIssued,
            };
          }
        }
        return {
          name: item.name,
          quantity: item.quantity,
          unit: item.unit,
          category: (item.category as any) || "OTHER",
          inventoryItemId: item.inventoryItemId || null,
          issuedQuantity: existingIssued,
        };
      })
    );
  }
  
  // Если items передан, делаем полную замену позиций
  const updated = await prisma.maintenanceRequest.update({ 
    where: { id }, 
    data: {
      ...updateData,
      // Если items передан, удаляем старые и создаем новые
      items: processedItems ? {
        deleteMany: {}, // Удаляем все старые позиции
        create: processedItems
      } : undefined
    },
    include: {
      requester: {
        include: {
          user: { select: { id: true } }
        }
      },
      approvedBy: true,
      items: {
        include: {
          inventoryItem: {
            select: { id: true, name: true, quantity: true, unit: true }
          }
        }
      }
    }
  });

  // 📦 Синхронизация со складом: списание (ISSUE) или приход + автовыдача (PURCHASE) при DONE
  let stockResult = null;
  if (newStatus === "DONE" && previousStatus !== "DONE") {
    if (request.type === "ISSUE") {
      stockResult = await deductStockForRequest(id, user.employeeId);
      if (stockResult.warnings.length > 0) {
        console.warn(`Предупреждения при списании для заявки #${id}:`, stockResult.warnings);
      }
    } else if (request.type === "PURCHASE") {
      stockResult = await fulfillPurchaseRequestThroughWarehouse(id, user.employeeId);
    }
  }

  // 📱 Telegram уведомление заявителю при завершении заявки
  if (updated.status === 'DONE' && previousStatus !== 'DONE') {
    try {
      const requesterId = updated.requester.user?.id;
      if (requesterId) {
        const requestTitle = updated.title || `Заявка #${updated.id}`;
        let message = `✅ <b>Заявка выполнена!</b>\n\n` +
          `🔢 ID заявки: #${updated.id}\n` +
          `📝 Тема: ${requestTitle}\n\n`;
        
        // Добавляем информацию о списании со склада
        if (stockResult && stockResult.transactions.length > 0) {
          message += `📦 <b>Списано со склада:</b>\n`;
          for (const tx of stockResult.transactions) {
            message += `  • ${tx.itemName}: ${tx.deducted}, остаток: ${tx.remainingStock}\n`;
          }
          if (stockResult.warnings.length > 0) {
            message += `\n⚠️ <b>Предупреждения:</b>\n`;
            for (const w of stockResult.warnings) {
              message += `  • ${w}\n`;
            }
          }
        }
        
        message += `\nВаша заявка была успешно выполнена.`;
        await sendTelegramMessage(requesterId, message);
      }
    } catch (error) {
      console.error('Ошибка отправки Telegram уведомления:', error);
    }
  }

  if (newStatus && newStatus !== previousStatus) {
    await recordMaintenanceAudit(user.id, "UPDATE_MAINTENANCE_STATUS", {
      id,
      title: updated.title,
      type: updated.type,
      previousStatus,
      newStatus,
    });
  }

  // Возвращаем результат с информацией о складских операциях
  const response: any = updated;
  if (stockResult) {
    response.stockDeduction = stockResult;
  }

  res.json(response);
});

// POST /api/maintenance/:id/return-to-progress - возврат выполненной заявки в статус «В работе»
router.post("/:id/return-to-progress", checkRole(["DEVELOPER", "DIRECTOR", "DEPUTY", "ADMIN", "ZAVHOZ"]), validate(returnToProgressMaintenanceSchema), async (req, res) => {
  const id = Number(req.params.id);
  const user = req.user!;
  const returnStock = Boolean(req.body?.returnStock);

  const request = await prisma.maintenanceRequest.findUnique({
    where: { id },
    include: {
      items: true,
      requester: {
        include: {
          user: { select: { id: true, role: true } }
        }
      }
    }
  });

  if (!request) {
    return res.status(404).json({ message: "Заявка не найдена" });
  }

  if (request.status !== "DONE" && request.status !== "COMPLETED") {
    return res.status(400).json({ message: "Вернуть в работу можно только выполненные заявки" });
  }

  // Если явно запрошен физический возврат товаров на баланс склада
  if (returnStock && request.type === "ISSUE") {
    await reverseStockForRequest(id, user.employeeId);
  }

  // Обновляем заявку: переводим в IN_PROGRESS и сбрасываем факт подтверждения получения
  const updated = await prisma.maintenanceRequest.update({
    where: { id },
    data: {
      status: "IN_PROGRESS",
      receivedById: null,
      receivedAt: null,
    },
    include: {
      requester: {
        include: {
          user: { select: { id: true, role: true } }
        }
      },
      approvedBy: true,
      receivedBy: true,
      items: {
        include: {
          inventoryItem: {
            select: { id: true, name: true, quantity: true, unit: true, type: true }
          }
        }
      }
    }
  });

  res.json(updated);
});

// POST /api/maintenance/:id/fulfill - частичная или полная выдача завхозом
router.post("/:id/fulfill", checkRole(["DEVELOPER", "DIRECTOR", "ADMIN", "ZAVHOZ"]), validate(fulfillMaintenanceSchema), async (req, res) => {
  const id = Number(req.params.id);
  const user = req.user!;
  const { issuedItems } = req.body;

  const request = await prisma.maintenanceRequest.findUnique({
    where: { id },
    include: {
      items: true,
      requester: {
        include: {
          user: { select: { id: true } }
        }
      }
    }
  });

  if (!request) {
    return res.status(404).json({ message: "Заявка не найдена" });
  }

  if (request.type !== "ISSUE" && request.type !== "PURCHASE") {
    return res.status(400).json({ message: "Выдача доступна только для заявок на выдачу (ISSUE) или покупку (PURCHASE)" });
  }

  if (request.status !== "APPROVED" && request.status !== "IN_PROGRESS") {
    return res.status(400).json({ message: "Выдавать можно только одобренные заявки или заявки в работе" });
  }

  // Проводим по складу: для ISSUE — списываем со склада, для PURCHASE — приход на склад + автовыдача заявителю
  const stockResult = request.type === "PURCHASE"
    ? await fulfillPurchaseRequestThroughWarehouse(id, user.employeeId, issuedItems)
    : await deductStockForRequest(id, user.employeeId, issuedItems);

  // Переводим заявку в статус DONE
  const updated = await prisma.maintenanceRequest.update({
    where: { id },
    data: {
      status: "DONE",
    },
    include: {
      requester: {
        include: {
          user: { select: { id: true, role: true } }
        }
      },
      approvedBy: true,
      receivedBy: true,
      items: {
        include: {
          inventoryItem: {
            select: { id: true, name: true, quantity: true, unit: true, type: true }
          }
        }
      }
    }
  });

  // Проверяем, частичная ли выдача
  const isPartial = updated.items.some(
    (item) => (item.issuedQuantity ?? 0) < item.quantity
  );

  // 📱 Telegram уведомление заявителю о выдаче
  try {
    const requesterId = updated.requester.user?.id;
    if (requesterId) {
      const requestTitle = updated.title || `Заявка #${updated.id}`;
      let message = isPartial
        ? `⚠️ <b>Заявка выполнена ЧАСТИЧНО</b>\n\n`
        : `✅ <b>Заявка выполнена полностью!</b>\n\n`;
      
      message += `🔢 ID заявки: #${updated.id}\n` +
        `📝 Тема: ${requestTitle}\n\n` +
        `📦 <b>Выдано со склада:</b>\n`;
      
      for (const item of updated.items) {
        const issued = item.issuedQuantity ?? 0;
        if (issued < item.quantity) {
          message += `  • ${item.name}: <b>${issued}</b> из ${item.quantity} ${item.unit} (недостача: ${item.quantity - issued} ${item.unit})\n`;
        } else {
          message += `  • ${item.name}: <b>${issued}</b> ${item.unit} (выдано полностью)\n`;
        }
      }

      message += isPartial
        ? `\n<i>Пожалуйста, подтвердите получение выданной части товаров.</i>`
        : `\n<i>Пожалуйста, подтвердите получение товаров.</i>`;

      await sendTelegramMessage(requesterId, message);
    }
  } catch (error) {
    console.error('Ошибка отправки Telegram уведомления:', error);
  }

  const response: any = updated;
  response.stockDeduction = stockResult;
  response.isPartial = isPartial;

  return res.json(response);
});

// GET /api/maintenance/:id/stock-check - проверка наличия товаров на складе для заявки ISSUE
router.get("/:id/stock-check", checkRole(["DEVELOPER", "DIRECTOR", "DEPUTY", "ADMIN", "ZAVHOZ"]), async (req, res) => {
  const id = Number(req.params.id);
  if (Number.isNaN(id)) {
    return res.status(400).json({ message: "Invalid id" });
  }
  
  const request = await prisma.maintenanceRequest.findUnique({
    where: { id },
    select: { type: true },
  });
  
  if (!request) {
    return res.status(404).json({ message: "Заявка не найдена" });
  }
  
  if (request.type !== "ISSUE") {
    return res.json({ available: true, items: [], message: "Проверка только для заявок на выдачу" });
  }
  
  const result = await checkStockAvailability(id);
  return res.json(result);
});

// POST /api/maintenance/:id/approve - одобрить заявку
router.post("/:id/approve", checkRole(["DEVELOPER", "DIRECTOR", "DEPUTY"]), async (req, res) => {
  const id = Number(req.params.id);
  const user = req.user!;
  
  const request = await prisma.maintenanceRequest.findUnique({
    where: { id },
    include: {
      requester: {
        include: {
          user: { select: { role: true } }
        }
      }
    }
  });
  
  if (!request) {
    return res.status(404).json({ message: "Заявка не найдена" });
  }
  
  // Проверяем права на одобрение
  const requesterRole = request.requester.user?.role;
  const parentRepair = await prisma.maintenanceRequest.findFirst({
    where: { replacementRequestId: id },
    select: { id: true },
  });
  
  // Завуч может одобрять только заявки учителей (или замену по заявке учителя)
  if (user.role === "DEPUTY" && requesterRole !== "TEACHER") {
    return res.status(403).json({ message: "Вы можете одобрять только заявки учителей" });
  }
  
  // Директор не может одобрять обычные заявки учителей, кроме заявок на замену по акту неремонтопригодности
  if (user.role === "DIRECTOR" && requesterRole === "TEACHER" && !parentRepair) {
    return res.status(403).json({ message: "Заявки учителей одобряет завуч" });
  }
  
  const updated = await prisma.maintenanceRequest.update({
    where: { id },
    data: {
      status: "APPROVED",
      approvedById: user.employeeId,
      approvedAt: new Date(),
      rejectionReason: null
    },
    include: {
      requester: true,
      approvedBy: true
    }
  });

  // 📱 Telegram уведомление Завхозу об одобренной заявке
  try {
    const requestTitle = updated.title || `Заявка #${updated.id}`;
    const typeLabel = updated.type === "PURCHASE" ? "на покупку" : updated.type === "ISSUE" ? "на выдачу ТМЦ" : "на ремонт";
    const typeAction = updated.type === "PURCHASE" ? "Готова к закупке" : updated.type === "ISSUE" ? "Готова к выдаче со склада" : "Готова к выполнению";
    const typeIcon = updated.type === "PURCHASE" ? "🛒" : updated.type === "ISSUE" ? "📦" : "🔧";
    
    await notifyRole('ZAVHOZ', 
      `${typeIcon} <b>Заявка ${typeLabel} одобрена</b>\n\n` +
      `🔢 ID заявки: #${updated.id}\n` +
      `📝 Тема: ${requestTitle}\n` +
      `👤 От: ${updated.requester.firstName} ${updated.requester.lastName}\n\n` +
      `⚡ ${typeAction}`
    );
  } catch (error) {
    console.error('Ошибка отправки Telegram уведомления:', error);
  }
  
  res.json(updated);
});

// POST /api/maintenance/:id/reject - отклонить заявку
router.post("/:id/reject", checkRole(["DEVELOPER", "DIRECTOR", "DEPUTY"]), async (req, res) => {
  const id = Number(req.params.id);
  const { reason } = req.body;
  const user = req.user!;
  
  const request = await prisma.maintenanceRequest.findUnique({
    where: { id },
    include: {
      requester: {
        include: {
          user: { select: { role: true } }
        }
      }
    }
  });
  
  if (!request) {
    return res.status(404).json({ message: "Заявка не найдена" });
  }
  
  // Проверяем права на отклонение (аналогично одобрению)
  const requesterRole = request.requester.user?.role;
  
  if (user.role === "DEPUTY" && requesterRole !== "TEACHER") {
    return res.status(403).json({ message: "Вы можете отклонять только заявки учителей" });
  }
  
  if (user.role === "DIRECTOR" && requesterRole === "TEACHER") {
    return res.status(403).json({ message: "Заявки учителей обрабатывает завуч" });
  }
  
  const updated = await prisma.maintenanceRequest.update({
    where: { id },
    data: {
      status: "REJECTED",
      approvedById: user.employeeId,
      approvedAt: new Date(),
      rejectionReason: reason || null
    },
    include: {
      requester: true,
      approvedBy: true
    }
  });
  
  res.json(updated);
});

// POST /api/maintenance/:id/unrepairable - отметить ремонтную заявку как "Ремонту не подлежит" + потребовать замену на новое
router.post(
  "/:id/unrepairable",
  checkRole(["DEVELOPER", "DIRECTOR", "DEPUTY", "ADMIN", "ZAVHOZ"]),
  validate(unrepairableMaintenanceSchema),
  async (req, res) => {
    const id = Number(req.params.id);
    const user = req.user!;
    const {
      reason,
      needsReplacement,
      replacementTitle,
      replacementQuantity,
      replacementUnit,
      replacementCategory,
      replacementNote,
    } = req.body;

    const request = await prisma.maintenanceRequest.findUnique({
      where: { id },
      include: {
        requester: {
          include: {
            user: { select: { id: true, role: true } },
          },
        },
      },
    });

    if (!request) {
      return res.status(404).json({ message: "Заявка не найдена" });
    }

    if (request.type !== "REPAIR") {
      return res.status(400).json({ message: "Действие доступно только для заявок на ремонт" });
    }

    if (request.status === "REJECTED" || request.status === "DONE" || request.status === "COMPLETED") {
      return res.status(400).json({ message: "Заявка уже закрыта или отклонена" });
    }

    const trimmedReason = String(reason).trim();
    const shouldCreateReplacement = Boolean(needsReplacement);

    const { updated, replacementRequest } = await prisma.$transaction(async (tx) => {
      let createdReplacement: any = null;

      if (shouldCreateReplacement) {
        createdReplacement = await createReplacementRequestTx(tx, request, user, {
          reason: trimmedReason,
          replacementTitle,
          replacementQuantity,
          replacementUnit,
          replacementCategory,
          replacementNote,
        });
      }

      const updatedReq = await tx.maintenanceRequest.update({
        where: { id },
        data: {
          status: "REJECTED",
          isUnrepairable: true,
          unrepairableReason: trimmedReason,
          needsReplacement: shouldCreateReplacement,
          replacementRequestId: createdReplacement?.id ?? null,
          rejectionReason: `Ремонту не подлежит: ${trimmedReason}`,
          approvedById: request.approvedById ?? user.employeeId,
          approvedAt: request.approvedAt ?? new Date(),
        },
        include: {
          requester: {
            include: {
              user: { select: { role: true } },
            },
          },
          approvedBy: true,
          receivedBy: true,
          items: {
            include: {
              inventoryItem: {
                select: { id: true, name: true, quantity: true, unit: true, type: true },
              },
            },
          },
        },
      });

      return { updated: updatedReq, replacementRequest: createdReplacement };
    });

    await recordMaintenanceAudit(user.id, "MARK_UNREPAIRABLE", {
      id: updated.id,
      title: updated.title,
      reason: trimmedReason,
      needsReplacement: shouldCreateReplacement,
      replacementRequestId: replacementRequest?.id ?? null,
    });

    try {
      const requesterUserId = request.requester.user?.id;
      if (requesterUserId) {
        let msg =
          `🔧⚠️ <b>Ремонт невозможен (не подлежит ремонту)</b>\n\n` +
          `🔢 Заявка #${updated.id}: ${updated.title}\n` +
          `📝 Обоснование: ${trimmedReason}\n`;
        if (replacementRequest) {
          msg += `\n🛒 Автоматически создана заявка на замену #${replacementRequest.id}: ${replacementRequest.title}`;
        }
        await sendTelegramMessage(requesterUserId, msg);
      }
      if (replacementRequest && replacementRequest.status === "PENDING") {
        await notifyRole(
          "DIRECTOR",
          `🛒 <b>Требуется замена на новое (акт неремонтопригодности)</b>\n\n` +
            `🔢 Новая заявка #${replacementRequest.id}: ${replacementRequest.title}\n` +
            `🔗 По ремонту #${updated.id}\n` +
            `📝 Обоснование: ${trimmedReason}`
        );
      }
    } catch (error) {
      console.error("Ошибка отправки Telegram уведомления (unrepairable):", error);
    }

    return res.json({ request: updated, replacementRequest });
  }
);

// POST /api/maintenance/:id/recreate-replacement - создать заявку на замену повторно, если связанная заявка отсутствует или была удалена
router.post(
  "/:id/recreate-replacement",
  checkRole(["DEVELOPER", "DIRECTOR", "DEPUTY", "ADMIN", "ZAVHOZ"]),
  validate(recreateReplacementMaintenanceSchema),
  async (req, res) => {
    const id = Number(req.params.id);
    const user = req.user!;
    const {
      replacementTitle,
      replacementQuantity,
      replacementUnit,
      replacementCategory,
      replacementNote,
    } = req.body || {};

    const request = await prisma.maintenanceRequest.findUnique({
      where: { id },
      include: {
        requester: {
          include: {
            user: { select: { id: true, role: true } },
          },
        },
      },
    });

    if (!request) {
      return res.status(404).json({ message: "Заявка не найдена" });
    }

    if (request.type !== "REPAIR" || !request.isUnrepairable) {
      return res.status(400).json({ message: "Повторное создание замены доступно только для неремонтопригодных заявок" });
    }

    if (request.replacementRequestId) {
      const existingReplacement = await prisma.maintenanceRequest.findUnique({
        where: { id: request.replacementRequestId },
        select: { id: true, status: true },
      });
      if (existingReplacement) {
        return res.status(409).json({
          message: `Связанная заявка на замену #${existingReplacement.id} уже существует`,
        });
      }
    }

    const reasonText = (request.unrepairableReason || request.rejectionReason || "Ремонту не подлежит").trim();

    const { updated, replacementRequest } = await prisma.$transaction(async (tx) => {
      const createdReplacement = await createReplacementRequestTx(tx, request, user, {
        reason: reasonText,
        replacementTitle,
        replacementQuantity,
        replacementUnit,
        replacementCategory,
        replacementNote,
      });

      const updatedReq = await tx.maintenanceRequest.update({
        where: { id },
        data: {
          status: "REJECTED",
          needsReplacement: true,
          replacementRequestId: createdReplacement.id,
        },
        include: {
          requester: {
            include: {
              user: { select: { role: true } },
            },
          },
          approvedBy: true,
          receivedBy: true,
          items: {
            include: {
              inventoryItem: {
                select: { id: true, name: true, quantity: true, unit: true, type: true },
              },
            },
          },
        },
      });

      return { updated: updatedReq, replacementRequest: createdReplacement };
    });

    await recordMaintenanceAudit(user.id, "RECREATE_REPLACEMENT_REQUEST", {
      repairRequestId: updated.id,
      previousMissingReplacementId: request.replacementRequestId,
      newReplacementRequestId: replacementRequest.id,
    });

    try {
      if (replacementRequest.status === "PENDING") {
        await notifyRole(
          "DIRECTOR",
          `🛒 <b>Создана заявка на замену (повторно по акту неремонтопригодности)</b>\n\n` +
            `🔢 Новая заявка #${replacementRequest.id}: ${replacementRequest.title}\n` +
            `🔗 По ремонту #${updated.id}\n` +
            `📝 Обоснование: ${reasonText}`
        );
      }
    } catch (error) {
      console.error("Ошибка отправки Telegram уведомления (recreate-replacement):", error);
    }

    return res.status(201).json({ request: updated, replacementRequest });
  }
);

// POST /api/maintenance/:id/confirm-receipt - подтвердить получение
router.post("/:id/confirm-receipt", checkRole(["DEVELOPER", "DIRECTOR", "DEPUTY", "ADMIN", "TEACHER", "ZAVHOZ", "ACCOUNTANT"]), async (req, res) => {
  const id = Number(req.params.id);
  const user = req.user!;
  
  const request = await prisma.maintenanceRequest.findUnique({
    where: { id },
    include: { requester: true }
  });
  
  if (!request) {
    return res.status(404).json({ message: "Заявка не найдена" });
  }
  
  if (request.status !== "DONE") {
    return res.status(400).json({ message: "Заявка еще не выдана (не DONE)" });
  }
  
  // Только создатель может подтвердить получение
  if (request.requesterId !== user.employeeId && user.role !== "DEVELOPER" && user.role !== "ADMIN") {
    return res.status(403).json({ message: "Только создатель заявки может подтвердить получение" });
  }
  
  const updated = await prisma.maintenanceRequest.update({
    where: { id },
    data: {
      status: "COMPLETED",
      receivedById: user.employeeId,
      receivedAt: new Date(),
    },
    include: {
      requester: true,
      receivedBy: true
    }
  });
  
  res.json(updated);
});

// DELETE /api/maintenance/:id - удаление заявки
router.delete("/:id", checkRole(["DEVELOPER", "DIRECTOR", "ADMIN", "ZAVHOZ"]), async (req, res) => {
  const id = Number(req.params.id);
  const user = req.user!;
  if (Number.isNaN(id)) {
    return res.status(400).json({ message: "Invalid id" });
  }

  const existing = await prisma.maintenanceRequest.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      type: true,
      status: true,
      requesterId: true,
      replacementRequestId: true,
    },
  });

  if (!existing) {
    return res.status(204).send();
  }

  const unlinkedParents = await prisma.$transaction(async (tx) => {
    const parents = await tx.maintenanceRequest.findMany({
      where: { replacementRequestId: id },
      select: { id: true },
    });
    if (parents.length > 0) {
      await tx.maintenanceRequest.updateMany({
        where: { replacementRequestId: id },
        data: { replacementRequestId: null },
      });
    }
    await tx.maintenanceRequest.delete({ where: { id } });
    return parents.map((p) => p.id);
  });

  await recordMaintenanceAudit(user.id, "DELETE_MAINTENANCE_REQUEST", {
    deletedId: existing.id,
    title: existing.title,
    type: existing.type,
    status: existing.status,
    requesterId: existing.requesterId,
    unlinkedParentRepairIds: unlinkedParents,
  });

  return res.status(204).send();
});

// --- CleaningSchedule CRUD ---

// GET /api/maintenance/cleaning - список графиков уборки
router.get("/cleaning", checkRole(["DIRECTOR", "DEPUTY", "ADMIN", "ZAVHOZ"]), async (_req, res) => {
  const schedules = await prisma.cleaningSchedule.findMany({
    include: {
      assignedTo: { select: { id: true, firstName: true, lastName: true } },
      logs: {
        orderBy: { timestamp: "desc" },
        take: 5,
      },
    },
    orderBy: { area: "asc" },
  });
  
  return res.json(schedules);
});

// POST /api/maintenance/cleaning - создать график уборки
router.post("/cleaning", checkRole(["DIRECTOR", "DEPUTY", "ADMIN", "ZAVHOZ"]), async (req, res) => {
  const { area, frequency, assignedToId } = req.body;
  
  const schedule = await prisma.cleaningSchedule.create({
    data: {
      area,
      frequency,
      assignedToId: assignedToId || null,
    },
    include: {
      assignedTo: { select: { id: true, firstName: true, lastName: true } },
    },
  });
  
  return res.status(201).json(schedule);
});

// PUT /api/maintenance/cleaning/:id - обновить график
router.put("/cleaning/:id", checkRole(["DIRECTOR", "DEPUTY", "ADMIN", "ZAVHOZ"]), async (req, res) => {
  const { id } = req.params;
  const { area, frequency, assignedToId } = req.body;
  
  const schedule = await prisma.cleaningSchedule.update({
    where: { id: Number(id) },
    data: { area, frequency, assignedToId },
    include: {
      assignedTo: { select: { id: true, firstName: true, lastName: true } },
    },
  });
  
  return res.json(schedule);
});

// DELETE /api/maintenance/cleaning/:id
router.delete("/cleaning/:id", checkRole(["DIRECTOR", "ADMIN", "ZAVHOZ"]), async (req, res) => {
  const { id } = req.params;
  await prisma.cleaningSchedule.delete({ where: { id: Number(id) } });
  return res.status(204).send();
});

// POST /api/maintenance/cleaning/:id/log - отметить выполнение уборки
router.post("/cleaning/:id/log", checkRole(["DIRECTOR", "DEPUTY", "ADMIN", "TEACHER", "ZAVHOZ"]), async (req, res) => {
  const { id } = req.params;
  
  const log = await prisma.cleaningLog.create({
    data: {
      scheduleId: Number(id),
    },
  });
  
  return res.status(201).json(log);
});

// --- Equipment CRUD ---

// GET /api/maintenance/equipment - список оборудования
router.get("/equipment", checkRole(["DIRECTOR", "DEPUTY", "ADMIN", "ZAVHOZ"]), async (_req, res) => {
  const equipment = await prisma.equipment.findMany({
    orderBy: { nextCheckup: "asc" },
  });
  
  return res.json(equipment);
});

// POST /api/maintenance/equipment - добавить оборудование
router.post("/equipment", checkRole(["DIRECTOR", "DEPUTY", "ADMIN", "ZAVHOZ"]), async (req, res) => {
  const { name, location, lastCheckup, nextCheckup } = req.body;
  
  const equipment = await prisma.equipment.create({
    data: {
      name,
      location: location || null,
      lastCheckup: new Date(lastCheckup),
      nextCheckup: new Date(nextCheckup),
    },
  });
  
  return res.status(201).json(equipment);
});

// PUT /api/maintenance/equipment/:id - обновить оборудование
router.put("/equipment/:id", checkRole(["DIRECTOR", "DEPUTY", "ADMIN", "ZAVHOZ"]), async (req, res) => {
  const { id } = req.params;
  const { name, location, lastCheckup, nextCheckup } = req.body;
  
  const equipment = await prisma.equipment.update({
    where: { id: Number(id) },
    data: {
      name,
      location,
      lastCheckup: lastCheckup ? new Date(lastCheckup) : undefined,
      nextCheckup: nextCheckup ? new Date(nextCheckup) : undefined,
    },
  });
  
  return res.json(equipment);
});

// DELETE /api/maintenance/equipment/:id
router.delete("/equipment/:id", checkRole(["DIRECTOR", "ADMIN", "ZAVHOZ"]), async (req, res) => {
  const { id } = req.params;
  await prisma.equipment.delete({ where: { id: Number(id) } });
  return res.status(204).send();
});

// GET /api/maintenance/equipment/reminders - напоминания о проверках
router.get("/equipment/reminders", checkRole(["DIRECTOR", "DEPUTY", "ADMIN", "ZAVHOZ"]), async (req, res) => {
  const { days = 30 } = req.query;
  
  const upcomingCheckups = await prisma.equipment.findMany({
    where: {
      nextCheckup: {
        lte: new Date(Date.now() + Number(days) * 24 * 3600 * 1000),
      },
    },
    orderBy: { nextCheckup: "asc" },
  });
  
  return res.json(upcomingCheckups);
});

export default router;
