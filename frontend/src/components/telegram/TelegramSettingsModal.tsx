// src/components/telegram/TelegramSettingsModal.tsx
import { Modal } from "../Modal";
import { TelegramConnectCard } from "./TelegramConnectCard";

export function TelegramSettingsModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Telegram-уведомления"
      eyebrow="Профиль"
      description="Заявки с сайта, согласования, статус ваших заявок и сводка дня — в Telegram."
    >
      {isOpen ? <TelegramConnectCard showPreferences /> : null}
    </Modal>
  );
}
