// src/services/applicantEvents.ts
// События встреч с соискателями: сервис публикует, бот подписывается. Ошибка подписчика не ломает запрос.
import { EventEmitter } from "events";
import type { MeetingCard } from "./ApplicantService";

type ApplicantEventMap = {
  /** Пришёл отклик с сайта */
  responded: { applicantId: number; repeated: boolean };
  /** Изменились время, итог или сведения: бот обновляет свои сообщения */
  meetingChanged: { meetingId: number };
  /** Собеседующим есть что сообщить: назначили, перенесли или отменили — и сделал это кто-то другой */
  interviewerNotice: { kind: "assigned" | "moved" | "cancelled"; meeting: MeetingCard; employeeIds: number[] };
};

const emitter = new EventEmitter();

export const applicantEvents = {
  on<K extends keyof ApplicantEventMap>(event: K, listener: (payload: ApplicantEventMap[K]) => Promise<void>) {
    emitter.on(event, (payload: ApplicantEventMap[K]) => {
      listener(payload).catch((error) => console.error(`[applicantEvents] ${event}:`, error));
    });
  },
  emit<K extends keyof ApplicantEventMap>(event: K, payload: ApplicantEventMap[K]) {
    emitter.emit(event, payload);
  },
};
