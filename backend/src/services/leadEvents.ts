// src/services/leadEvents.ts
// Шина событий заявок: сервис публикует, Telegram-бот подписывается.
// Развязывает LeadService и бота (без циклических импортов), ошибки подписчиков
// никогда не ломают основной запрос.
import { EventEmitter } from "events";
import type { LeadView, LeadActor } from "./LeadService";

export interface LeadCreatedEvent {
  lead: LeadView;
  previousLeads: Array<{ id: number; createdAt: Date; status: string }>;
}

export interface LeadUpdatedEvent {
  lead: LeadView;
  changes: string[];
  actor: LeadActor;
}

export interface LeadCommentedEvent {
  lead: LeadView;
  text: string;
  actor: LeadActor;
}

export interface LeadRepeatedEvent {
  lead: LeadView;
  source: string;
}

type LeadEventMap = {
  created: LeadCreatedEvent;
  repeated: LeadRepeatedEvent;
  updated: LeadUpdatedEvent;
  commented: LeadCommentedEvent;
  deleted: { leadId: number };
};

type Listener<T> = (payload: T) => void | Promise<void>;

class LeadEventBus {
  private emitter = new EventEmitter();

  on<K extends keyof LeadEventMap>(event: K, listener: Listener<LeadEventMap[K]>) {
    this.emitter.on(event, (payload: LeadEventMap[K]) => {
      try {
        const result = listener(payload);
        if (result && typeof (result as Promise<void>).catch === "function") {
          (result as Promise<void>).catch((error) => console.error(`[leadEvents] ${event} listener failed:`, error));
        }
      } catch (error) {
        console.error(`[leadEvents] ${event} listener failed:`, error);
      }
    });
  }

  emit<K extends keyof LeadEventMap>(event: K, payload: LeadEventMap[K]) {
    this.emitter.emit(event, payload);
  }

  removeAllListeners() {
    this.emitter.removeAllListeners();
  }
}

export const leadEvents = new LeadEventBus();
