// src/config.ts
import dotenv from "dotenv";
dotenv.config();

const defaultOrigins = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "https://mezon-admin-frontend.onrender.com",
  "https://erp.mezon.uz",
];

const resolveOrigins = () => {
  const raw = process.env.CORS_ORIGIN || process.env.CORS_ORIGINS;
  if (!raw) return defaultOrigins;
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
};

const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET || (process.env.NODE_ENV === "production" ? "" : "dev_secret_change_me");
  if (process.env.NODE_ENV === "production" && (!secret || secret === "dev_secret_change_me")) {
    throw new Error("FATAL: JWT_SECRET must be explicitly set to a strong secret in production");
  }
  return secret;
};

export const config = {
  port: parseInt(process.env.PORT || "4000", 10),
  jwtSecret: getJwtSecret(),
  jwtExpiresIn: "12h",
  nodeEnv: process.env.NODE_ENV || "development",
  corsOrigins: resolveOrigins(),
  // Groq API для AI проверки контрольных
  groqApiKey: process.env.GROQ_API_KEY || "",
  groqModel: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
  groqBlitzModel: process.env.GROQ_BLITZ_MODEL || "llama-3.1-8b-instant",
  groqHeavyModel: process.env.GROQ_HEAVY_MODEL || "openai/gpt-oss-120b",
  // Базовый URL для публичных ссылок на контрольные
  publicExamBaseUrl: process.env.PUBLIC_EXAM_BASE_URL || "http://localhost:5173/exam",

  // 1C OData Integration
  oneCBaseUrl: process.env.ONEC_BASE_URL || "http://100.66.251.128/mezon_db/odata/standard.odata",
  oneCUser: process.env.ONEC_USER || "Главный бухгалтер",
  oneCPassword: process.env.ONEC_PASSWORD || "",
  oneCTimeoutMs: parseInt(process.env.ONEC_TIMEOUT_MS || "60000", 10),
  oneCCronSchedule: process.env.ONEC_CRON_SCHEDULE || "*/15 * * * *", // каждые 15 минут
};
