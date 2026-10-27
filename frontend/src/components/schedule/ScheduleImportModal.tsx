// src/components/schedule/ScheduleImportModal.tsx
import React, { useState, useRef } from "react";
import { Modal } from "../Modal";
import { Button } from "../ui/button";
import { toast } from "sonner";
import { api } from "../../lib/api";
import { UploadCloud, FileSpreadsheet, AlertCircle, CheckCircle2, ShieldCheck } from "lucide-react";
import type { ScheduleDiffResult } from "./ScheduleDiffModal";

interface ScheduleImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPreviewReady: (result: ScheduleDiffResult, file: File) => void;
}

export const ScheduleImportModal: React.FC<ScheduleImportModalProps> = ({
  isOpen,
  onClose,
  onPreviewReady,
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setFile(e.target.files[0]);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      setFile(e.dataTransfer.files[0]);
    }
  };

  const handleUploadAndAnalyze = async () => {
    if (!file) {
      toast.error("Пожалуйста, выберите файл для загрузки");
      return;
    }

    try {
      setIsLoading(true);
      const formData = new FormData();
      formData.append("file", file);

      // Отправляем на бэкенд для расчета Diff
      const response = await api.post<ScheduleDiffResult>(
        "/api/schedule/import/preview",
        formData
      );

      toast.success("Файл расписания успешно разобран!", {
        description: `Найдено уроков: ${response.stats.totalIncoming}. Изменений: ${
          response.stats.addedCount + response.stats.modifiedCount + response.stats.removedCount
        }`,
      });

      onPreviewReady(response, file);
      onClose();
    } catch (err: any) {
      toast.error("Ошибка при разборе расписания", {
        description: err?.message || "Убедитесь, что файл соответствует формату расписания",
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Импорт школьного расписания"
      size="md"
    >
      <div className="space-y-4">
        {/* Ролевой бейдж безопасности */}
        <div className="flex items-center gap-2 p-2.5 rounded-xl bg-tint-blue/10 border border-macos-blue/20 text-[12px] text-macos-blue">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>Доступ к обновлению расписания разрешен (Завуч / Администратор)</span>
        </div>

        {/* Дропзона загрузки файла */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-2.5 ${
            isDragOver
              ? "border-macos-blue bg-tint-blue/10"
              : file
              ? "border-macos-green/50 bg-macos-green/5"
              : "border-[var(--separator)] hover:border-macos-blue/50 hover:bg-fill-quaternary/30"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv, .xlsx, .xls"
            onChange={handleFileChange}
            className="hidden"
          />

          {file ? (
            <>
              <div className="w-12 h-12 rounded-full bg-macos-green/15 text-macos-green flex items-center justify-center">
                <FileSpreadsheet className="w-6 h-6" />
              </div>
              <div className="text-center">
                <p className="text-[14px] font-semibold text-text-primary">{file.name}</p>
                <p className="text-[12px] text-text-tertiary">
                  {(file.size / 1024).toFixed(1)} КБ • Нажмите для выбора другого файла
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="w-12 h-12 rounded-full bg-fill-quaternary text-text-secondary flex items-center justify-center">
                <UploadCloud className="w-6 h-6" />
              </div>
              <div className="text-center">
                <p className="text-[14px] font-medium text-text-primary">
                  Перетащите файл расписания сюда
                </p>
                <p className="text-[12px] text-text-tertiary mt-0.5">
                  Поддерживаются форматы Excel (.xlsx) и CSV (.csv)
                </p>
              </div>
            </>
          )}
        </div>

        {/* Подсказка о формате */}
        <div className="text-[12px] text-text-tertiary bg-fill-quaternary/40 p-3 rounded-xl space-y-1">
          <p className="font-semibold text-text-secondary flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-macos-blue" /> Формат файла:
          </p>
          <p>
            • Таблица со днями недели (Понедельник, Вторник...) и колонками классов (5-А, 6-А...).
          </p>
          <p>
            • После загрузки откроется <strong>окно сравнения (Diff)</strong>: вы сможете увидеть все изменения и применить их выборочно только к нужным дням.
          </p>
        </div>

        {/* Кнопки */}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--separator)]">
          <Button variant="outline" size="sm" onClick={onClose} disabled={isLoading}>
            Отмена
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={handleUploadAndAnalyze}
            disabled={!file || isLoading}
          >
            {isLoading ? "Анализ расписания…" : "Проверить изменения (Diff)"}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
