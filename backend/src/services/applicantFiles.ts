// src/services/applicantFiles.ts
// Какие файлы принимаем к карточке соискателя. Браузеру не верим: тип — по расширению, содержимое — по подписи.
import path from "path";
import { ValidationError } from "../utils/errors";

const ZIP = [0x50, 0x4b, 0x03, 0x04];
const TYPES: Record<string, { mime: string; signature: number[] }> = {
  ".pdf": { mime: "application/pdf", signature: [0x25, 0x50, 0x44, 0x46] },
  ".doc": { mime: "application/msword", signature: [0xd0, 0xcf, 0x11, 0xe0] },
  ".docx": { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", signature: ZIP },
  ".jpg": { mime: "image/jpeg", signature: [0xff, 0xd8, 0xff] },
  ".jpeg": { mime: "image/jpeg", signature: [0xff, 0xd8, 0xff] },
  ".png": { mime: "image/png", signature: [0x89, 0x50, 0x4e, 0x47] },
};

export const MAX_SITE_FILE_BYTES = 5 * 1024 * 1024;

/** Файл с открытой формы сайта: проверяем строже, чем загрузку сотрудником */
export function checkSiteFile(rawName: string, data: Buffer): { name: string; mimeType: string; data: Buffer } {
  // eslint-disable-next-line no-control-regex
  const name = path.basename(rawName.replace(/\\/g, "/")).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").trim();
  const extension = path.extname(name).toLowerCase();
  const type = TYPES[extension];
  if (!type) throw new ValidationError("Можно приложить PDF, Word или фото (JPG, PNG)");
  if (!data.length || data.length > MAX_SITE_FILE_BYTES) throw new ValidationError("Файл должен быть не больше 5 МБ");
  if (!type.signature.every((byte, index) => data[index] === byte)) throw new ValidationError("Файл повреждён или это другой формат");
  return { name: `${path.basename(name, path.extname(name)).slice(0, 120) || "Резюме"}${extension}`, mimeType: type.mime, data };
}
