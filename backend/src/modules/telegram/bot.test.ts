import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Telegram } from "telegraf";
import { startTelegramBot, stopTelegramBot } from "./bot";
import { isBotReady } from "./notifier";

describe("запуск бота при нестабильной сети", () => {
  let getMe: Array<"fail" | "denied" | "ok">;
  let api: any;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "1234567:LOCAL_FAKE_TOKEN_FOR_TESTS_ONLY");
    vi.stubEnv("TELEGRAM_WEBHOOK_URL", "https://local.test/hook");
    vi.stubEnv("TELEGRAM_CRON_DISABLED", "true");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    api = vi.spyOn(Telegram.prototype as any, "callApi").mockImplementation(async (...args: any[]) => {
      if (args[0] !== "getMe") return true;
      const step = getMe.shift();
      if (step === "fail") throw new Error("request to https://api.telegram.org/bot1234567:LOCAL_FAKE_TOKEN_FOR_TESTS_ONLY/getMe failed");
      if (step === "denied") throw new Error("401: Unauthorized");
      return { id: 1, is_bot: true, first_name: "Т", username: "test_bot" };
    });
  });
  afterEach(() => {
    stopTelegramBot();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  const calls = () => api.mock.calls.filter(([method]: any[]) => method === "getMe").length;

  it("подключается со следующей попытки и не пишет токен в журнал", async () => {
    getMe = ["fail", "fail", "ok"];
    await startTelegramBot();
    expect(isBotReady()).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(isBotReady()).toBe(false);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(isBotReady()).toBe(true);
    expect(JSON.stringify((console.error as any).mock.calls)).not.toContain("LOCAL_FAKE");
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(calls()).toBe(3);
  });
  it("с неверным токеном не повторяет", async () => {
    getMe = ["denied"];
    await startTelegramBot();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(calls()).toBe(1);
  });
  it("после остановки не оживает", async () => {
    getMe = ["fail", "ok"];
    await startTelegramBot();
    stopTelegramBot();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(calls()).toBe(1);
    expect(isBotReady()).toBe(false);
  });
});
