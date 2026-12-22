// src/app.ts
import express from "express";
import cors from "cors";
import morgan from "morgan";
import cookieParser from "cookie-parser";
import { authMiddleware } from "./middleware/auth";
import { errorHandler } from "./middleware/errorHandler";
import { config } from "./config";

// Импорты роутов
import authRoutes from "./routes/auth.routes";
import dashboardRoutes from "./routes/dashboard.routes";
import childrenRoutes from "./routes/children.routes";
import parentsRoutes from "./routes/parents.routes";
import employeesRoutes from "./routes/employees.routes";
import clubsRoutes from "./routes/clubs.routes";
import attendanceRoutes from "./routes/attendance.routes";
import financeRoutes from "./routes/finance.routes";
import inventoryRoutes from "./routes/inventory.routes";
import menuRoutes from "./routes/menu.routes";
import maintenanceRoutes from "./routes/maintenance.routes";
import securityRoutes from "./routes/security.routes";
import actionlogRoutes from "./routes/actionlog.routes";
import groupsRoutes from "./routes/groups.routes";
import notificationsRoutes from "./routes/notifications.routes";
import documentsRoutes from "./routes/documents.routes";
import ordersRoutes from "./routes/orders.routes";
import calendarRoutes from "./routes/calendar.routes";
import feedbackRoutes from "./routes/feedback.routes";
import procurementRoutes from "./routes/procurement.routes";
import recipesRoutes from "./routes/recipes.routes";
import staffingRoutes from "./routes/staffing.routes";
import integrationRoutes from "./routes/export.routes";
import oneCIntegrationRoutes from "./modules/onec/routes/sync.routes";
import oneCDataRoutes from "./modules/onec/routes/onec-data.routes";
import usersRoutes from "./routes/users.routes";
import aiRoutes from "./routes/ai.routes";
import scheduleRoutes from "./routes/schedule.routes";
import settingsRoutes from "./routes/settings.routes";
import lmsSchoolRoutes from "./routes/lms-school.routes";
import permissionsRoutes from "./routes/permissions.routes";
import examsRoutes from "./routes/exams.routes";
import publicExamsRoutes from "./routes/public-exams.routes";
import publicLeadsRoutes from "./routes/public-leads.routes";
import publicApplicantsRoutes from "./routes/public-applicants.routes";
import leadsRoutes from "./routes/leads.routes";
import tasksRoutes from "./routes/tasks.routes";
import applicantsRoutes from "./routes/applicants.routes";
import telegramRoutes from "./routes/telegram.routes";
import { telegramWebhookMiddleware } from "./modules/telegram/bot";
import { WEBHOOK_PATH } from "./modules/telegram/config";
import knowledgeBaseRoutes from "./routes/knowledge-base.routes";
import uploadRoutes from "./routes/upload.routes";
import analyticsRoutes from "./routes/analytics.routes";
import ingredientsRoutes from "./routes/ingredients.routes";
import contractsRoutes from "./routes/contracts.routes";
import invoicesRoutes from "./routes/invoices.routes";
import path from "path";

const app = express();

app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use((req, res, next) => {
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (!req.path.startsWith("/uploads") && !req.path.startsWith("/api/uploads")) {
    res.setHeader("X-Frame-Options", "DENY");
  }
  next();
});

app.use(cors({
  origin: (origin, callback) => {
    // Разрешаем запросы без Origin (мобильные клиенты, curl, server-to-server)
    if (!origin) return callback(null, true);

    // Сверяем с белым списком разрешенных доменов из config.corsOrigins
    if (
      config.corsOrigins.includes(origin) ||
      (config.nodeEnv !== "production" && (origin.startsWith("http://localhost:") || origin.startsWith("http://127.0.0.1:")))
    ) {
      return callback(null, true);
    }
    callback(null, false);
  },
  credentials: true,
}));

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true, limit: "50mb" }));
app.use(cookieParser());
app.use(morgan("dev"));

// Health check endpoint (public)
app.get("/", (_req, res) => {
  res.json({ status: "ok", service: "Mezon Admin API", timestamp: new Date().toISOString() });
});
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// Публичные роуты
app.use("/api/auth", authRoutes);
app.use("/api/public/exams", publicExamsRoutes); // Публичный доступ к контрольным для студентов
// Приём заявок и read-only выгрузка. Оба маршрута со своими ключами, до JWT.
app.use("/api/public/leads", publicLeadsRoutes);
app.use("/api/public/applicants", publicApplicantsRoutes); // «Работа у нас» на сайте
app.post(WEBHOOK_PATH, telegramWebhookMiddleware); // Вебхук Telegram (проверка secret_token внутри)

// Загруженные файлы (сканы документов, приказы) — только после входа: раньше они открывались
// по прямой ссылке кому угодно. Браузер сам присылает cookie сессии при просмотре и скачивании.
const UPLOADS_DIR = path.resolve(process.cwd(), "uploads");
const uploadsMiddleware = [
  authMiddleware,
  (_req: express.Request, res: express.Response, next: express.NextFunction) => {
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self' data: blob:; object-src 'self' data: blob:; img-src 'self' data: blob:; media-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors *"
    );
    res.setHeader("Cache-Control", "private, no-store");
    next();
  },
  express.static(UPLOADS_DIR, { cacheControl: false }),
];
app.use("/uploads", ...uploadsMiddleware);
app.use("/api/uploads", ...uploadsMiddleware);

// Защита всех остальных маршрутов
app.use(authMiddleware);

app.use("/api/upload", uploadRoutes);
// 3. Эти роуты теперь защищены:
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/children", childrenRoutes);
app.use("/api/parents", parentsRoutes);
app.use("/api/employees", employeesRoutes);
app.use("/api/clubs", clubsRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/finance/invoices", invoicesRoutes);
app.use("/api/finance", financeRoutes);
app.use("/api", contractsRoutes);
app.use("/api/inventory", inventoryRoutes);
app.use("/api/menu", menuRoutes);
app.use("/api/maintenance", maintenanceRoutes);
app.use("/api/security", securityRoutes);
app.use("/api/actionlog", actionlogRoutes);
app.use("/api/groups", groupsRoutes);
app.use("/api/notifications", notificationsRoutes);
app.use("/api/documents", documentsRoutes);
app.use("/api/orders", ordersRoutes);
app.use("/api/calendar", calendarRoutes);
app.use("/api/feedback", feedbackRoutes);
app.use("/api/procurement", procurementRoutes);
app.use("/api/recipes", recipesRoutes);
app.use("/api/staffing", staffingRoutes);
app.use("/api/integration", integrationRoutes);
app.use("/api/integrations", oneCIntegrationRoutes);
app.use("/api/onec-data", oneCDataRoutes);
app.use("/api/users", usersRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/schedule", scheduleRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/lms/school", lmsSchoolRoutes);
app.use("/api/permissions", permissionsRoutes);
app.use("/api/exams", examsRoutes); // Управление контрольными для учителей/админов
app.use("/api/knowledge-base", knowledgeBaseRoutes); // База знаний
app.use("/api/analytics", analyticsRoutes);
app.use("/api/ingredients", ingredientsRoutes);
app.use("/api/leads", leadsRoutes); // Заявки с сайта
app.use("/api/applicants", applicantsRoutes); // Соискатели
app.use("/api/tasks", tasksRoutes); // Поручения
app.use("/api/telegram", telegramRoutes); // Привязка Telegram и настройки уведомлений

// Обработчик ошибок
app.use(errorHandler);

export default app;