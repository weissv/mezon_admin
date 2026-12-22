// src/services/taskEvents.ts
// События поручений: сервис публикует, бот подписывается. Ошибка подписчика не ломает запрос.
import { EventEmitter } from "events";

type TaskEventMap = {
  /** Исполнителю есть что прочитать: поставили, передали, вернули */
  toOwner: { taskId: number; kind: "assigned" | "returned" | "cancelled" | "comment"; note?: string };
  /** Автору есть что прочитать: перенесли срок, сдали результат */
  toAuthor: { taskId: number; kind: "moved" | "submitted" | "comment"; note?: string };
  /** Изменились сведения: бот обновляет свои сообщения */
  changed: { taskId: number };
};

const emitter = new EventEmitter();

export const taskEvents = {
  on<K extends keyof TaskEventMap>(event: K, listener: (payload: TaskEventMap[K]) => Promise<void>) {
    emitter.on(event, (payload: TaskEventMap[K]) => {
      listener(payload).catch((error) => console.error(`[taskEvents] ${event}:`, error));
    });
  },
  emit<K extends keyof TaskEventMap>(event: K, payload: TaskEventMap[K]) {
    emitter.emit(event, payload);
  },
};
