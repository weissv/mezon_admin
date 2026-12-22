// src/index.ts
import app from "./app";
import { config } from "./config";
import { prisma } from "./prisma";
import { AiService } from "./services/AiService";
import { startTelegramBot, stopTelegramBot } from "./modules/telegram/bot";
import { startMetaLeads, stopMetaLeads } from "./modules/meta-leads/poller";
import { startTaskSchedule, stopTaskSchedule } from "./services/taskSchedule";
import { ScheduleImportExportService } from "./services/ScheduleImportExportService";

// Интервал синхронизации Google Drive (30 минут)
const SYNC_INTERVAL_MS = 30 * 60 * 1000;

let googleDriveSyncTimeout: ReturnType<typeof setTimeout> | null = null;
let googleDriveSyncInterval: ReturnType<typeof setInterval> | null = null;
let consolidationTimeout: ReturnType<typeof setTimeout> | null = null;

/**
 * Очищает стартовые и фоновые таймеры при остановке сервера
 */
function clearStartupTimers(): void {
  if (googleDriveSyncTimeout) {
    clearTimeout(googleDriveSyncTimeout);
    googleDriveSyncTimeout = null;
  }
  if (googleDriveSyncInterval) {
    clearInterval(googleDriveSyncInterval);
    googleDriveSyncInterval = null;
  }
  if (consolidationTimeout) {
    clearTimeout(consolidationTimeout);
    consolidationTimeout = null;
  }
}

/**
 * Запускает автоматическую синхронизацию с Google Drive
 */
async function startGoogleDriveSync() {
  const apiKey = process.env.GOOGLE_DRIVE_API_KEY?.trim();
  const folderId = process.env.GOOGLE_DRIVE_FOLDER_ID?.trim();

  if (!apiKey || !folderId) {
    console.log("ℹ️ Google Drive sync отключён (переменные не заданы)");
    return;
  }

  console.log("🔄 Starting initial Google Drive sync...");
  try {
    const result = await AiService.syncGoogleDriveDocuments();
    console.log(`✅ Initial sync completed: ${result.synced} synced, ${result.updated} updated, ${result.skipped} skipped, ${result.errors} errors`);
  } catch (error) {
    console.error("❌ Initial Google Drive sync failed:", error);
  }

  if (googleDriveSyncInterval) {
    clearInterval(googleDriveSyncInterval);
  }

  // Запускаем периодическую синхронизацию
  googleDriveSyncInterval = setInterval(async () => {
    console.log("🔄 Running periodic Google Drive sync...");
    try {
      const result = await AiService.syncGoogleDriveDocuments();
      if (result.synced > 0 || result.updated > 0 || result.errors > 0) {
        console.log(`✅ Periodic sync: ${result.synced} new, ${result.updated} updated, ${result.errors} errors`);
      }
    } catch (error) {
      console.error("❌ Periodic Google Drive sync failed:", error);
    }
  }, SYNC_INTERVAL_MS);
  googleDriveSyncInterval.unref();
}

const server = app.listen(config.port, () => {
  console.log(`API running on http://0.0.0.0:${config.port}`);
  
  // Запускаем Telegram-бота (без него ERP продолжает работать)
  void startTelegramBot();

  // Забираем заявки из форм Facebook/Instagram (выключено, пока не заданы переменные)
  startMetaLeads();
  startTaskSchedule();
  
  // Запускаем синхронизацию Google Drive через 5 секунд после старта
  // чтобы дать время для инициализации базы данных
  googleDriveSyncTimeout = setTimeout(() => {
    googleDriveSyncTimeout = null;
    void startGoogleDriveSync();
  }, 5000);

  // Выполняем нормализацию и приведение в порядок предметов и групп
  consolidationTimeout = setTimeout(async () => {
    consolidationTimeout = null;
    try {
      console.log("🧹 Running schedule subjects consolidation...");
      const res = await ScheduleImportExportService.consolidateSubjects();
      console.log(
        `✅ Schedule subjects consolidated: merged ${res.mergedCount}, cleaned ${res.cleanedCount}, colored ${res.coloredCount}, Bahodur Eshonov employeeId=${res.bahodurEshonovId}`
      );
      console.log("📋 Consolidation details:", JSON.stringify(res.details));

      // Проверяем и выводим сводку классов и активных учеников без PII
      const allGroups = await prisma.group.findMany({
        select: {
          id: true,
          name: true,
          _count: {
            select: {
              children: { where: { status: "ACTIVE" } },
            },
          },
        },
        orderBy: { name: "asc" },
      });
      const totalActiveChildren = allGroups.reduce((sum, g) => sum + g._count.children, 0);
      console.log(
        `🏫 Current school classes summary: classes=${allGroups.length}, activeChildren=${totalActiveChildren}`,
        JSON.stringify(
          allGroups.map((g) => ({
            id: g.id,
            name: g.name,
            activeCount: g._count.children,
          }))
        )
      );
    } catch (err) {
      console.error("❌ Schedule subjects consolidation error:", err);
    }
  }, 2000);
});

server.on("close", clearStartupTimers);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    stopTelegramBot(signal);
    stopMetaLeads();
    stopTaskSchedule();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
