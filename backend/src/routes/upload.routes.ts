import { Router, Request, Response, NextFunction } from "express";
import multer, { FileFilterCallback } from "multer";
import path from "path";
import fs from "fs";
import { checkRole } from "../middleware/checkRole";
import { uploadRateLimiter } from "../middleware/rateLimiter";

const router = Router();

const UPLOADS_DIR = path.resolve(process.cwd(), "uploads");
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// 25MB максимальный размер файла
const MAX_FILE_SIZE = 25 * 1024 * 1024;
const PERSISTENT_DATA_URL_MAX_BYTES = 15 * 1024 * 1024;

// Белый список допустимых расширений и MIME-типов
const ALLOWED_EXTENSIONS = new Set([
  ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".csv", ".txt", ".rtf",
  ".jpg", ".jpeg", ".png", ".webp", ".gif", ".heic"
]);

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
  "text/plain",
  "application/rtf",
  "text/rtf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "image/heif",
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const rawExt = path.extname(file.originalname).toLowerCase();
    const cleanExt = ALLOWED_EXTENSIONS.has(rawExt) ? rawExt : "";
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, `file-${uniqueSuffix}${cleanExt}`);
  },
});

const fileFilter = (
  _req: Request,
  file: Express.Multer.File,
  cb: FileFilterCallback
) => {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return cb(new Error(`Недопустимый тип файла (${ext}). Разрешены только документы и изображения.`));
  }
  if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
    return cb(new Error(`Недопустимый MIME-тип (${file.mimetype}).`));
  }
  cb(null, true);
};

const upload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter,
});

// Middleware-обертка для перехвата ошибок Multer (размер, тип)
const handleUpload = (req: Request, res: Response, next: NextFunction) => {
  const uploadSingle = upload.single("file");
  uploadSingle(req, res, (err: any) => {
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return res.status(400).json({ error: "Размер файла превышает допустимый лимит (25 МБ)" });
      }
      return res.status(400).json({ error: `Ошибка загрузки: ${err.message}` });
    } else if (err) {
      return res.status(400).json({ error: err.message || "Недопустимый файл для загрузки" });
    }
    next();
  });
};

// POST /api/upload
router.post(
  "/",
  uploadRateLimiter,
  checkRole(["DEPUTY", "ADMIN", "ACCOUNTANT", "DIRECTOR", "TEACHER"]),
  handleUpload,
  (req: Request, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "Файл не был загружен" });
      }
      const url = `/api/uploads/${req.file.filename}`;
      let dataUrl: string | undefined;
      if (req.file.size <= PERSISTENT_DATA_URL_MAX_BYTES) {
        const buffer = fs.readFileSync(req.file.path);
        dataUrl = `data:${req.file.mimetype || "application/octet-stream"};base64,${buffer.toString("base64")}`;
      }
      return res.status(200).json({
        url,
        fileUrl: url,
        dataUrl,
        fileName: path.basename(req.file.originalname),
        fileSize: req.file.size,
        fileType: req.file.mimetype,
      });
    } catch (error) {
      console.error("Upload error:", error);
      return res.status(500).json({ error: "Internal server error" });
    }
  }
);

export default router;
