// src/layouts/MainLayout.tsx
import { useEffect, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import clsx from "clsx";
import { Menu, GraduationCap, PanelLeft, Search } from "lucide-react";
import SideNav from "../components/SideNav";
import CommandPalette, { openCommandPalette } from "../components/CommandPalette";
import DoomGame from "../components/DoomGame";
import { Toaster } from "sonner";
import { useKonamiCode } from "../hooks/useKonamiCode";
import { useAuth } from "../hooks/useAuth";
import { MODULE_LINKS, MODULE_SECTION_LABELS } from "../lib/modules";
import { Spinner } from "../components/ui/LoadingState";
import { ErrorBoundary } from "../components/ui/ErrorBoundary";

const todayRaw = new Intl.DateTimeFormat("ru-RU", {
  weekday: "long",
  day: "numeric",
  month: "long",
}).format(new Date());
const todayLabel = todayRaw.charAt(0).toUpperCase() + todayRaw.slice(1);

const SIDEBAR_STORAGE_KEY = "mezon.sidebar.collapsed";
const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

const readCollapsed = () => {
  try {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
};

export default function MainLayout() {
  const { user, isLoading } = useAuth();
  const location = useLocation();
  const [showDoom, setShowDoom] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readCollapsed);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, sidebarCollapsed ? "1" : "0");
    } catch {
      /* storage недоступен — состояние просто не сохранится */
    }
  }, [sidebarCollapsed]);
  const currentModule = MODULE_LINKS.find(
    (link) => location.pathname === link.path || location.pathname.startsWith(`${link.path}/`)
  );

  useKonamiCode(() => {
    if (user) setShowDoom(true);
  });

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-canvas">
        <div className="flex flex-col items-center gap-3">
          <Spinner size="lg" />
          <span className="text-[13px] text-text-tertiary tracking-[-0.01em]">
            Загрузка рабочего пространства...
          </span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-bg-canvas px-6 text-center">
        <div className="max-w-md space-y-4">
          <div className="mx-auto w-14 h-14 bg-surface-primary rounded-2xl flex items-center justify-center mb-2 shadow-subtle border border-border-card">
            <svg className="w-7 h-7 text-macos-blue" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
            </svg>
          </div>
          <p className="text-[20px] font-semibold text-text-primary tracking-[-0.02em]">
            Сессия завершена
          </p>
          <p className="text-[14px] text-text-tertiary leading-relaxed">
            Вы не авторизованы или время действия вашей сессии истекло.
          </p>
          <Link
            to="/auth/login"
            className="inline-flex items-center justify-center rounded-lg bg-accent px-5 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-accent-hover"
          >
            Перейти к авторизации
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className={clsx("mezon-app", sidebarCollapsed && "mezon-app--collapsed")}>
      {showDoom && <DoomGame onClose={() => setShowDoom(false)} />}

      <SideNav collapsed={sidebarCollapsed} />
      <CommandPalette />

      <div className="mezon-workspace">
        <header className="mezon-top-bar">
          <div className="mezon-top-bar__leading">
            <button
              className="mezon-mobile-menu-btn"
              onClick={() => {
                (window as any).toggleMobileMenu?.();
              }}
              aria-label="Открыть меню"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              className="mezon-sidebar-toggle"
              onClick={() => setSidebarCollapsed((prev) => !prev)}
              aria-label={sidebarCollapsed ? "Развернуть меню" : "Свернуть меню"}
              title={sidebarCollapsed ? "Развернуть меню" : "Свернуть меню"}
            >
              <PanelLeft className="h-[18px] w-[18px]" />
            </button>
            <nav className="mezon-breadcrumb" aria-label="Хлебные крошки">
              {currentModule?.section ? (
                <>
                  <span className="hidden sm:inline">{MODULE_SECTION_LABELS[currentModule.section]}</span>
                  <span className="mezon-breadcrumb__sep hidden sm:inline" aria-hidden="true">/</span>
                </>
              ) : null}
              <span className="mezon-breadcrumb__current">{currentModule?.label ?? "Mezon ERP"}</span>
            </nav>
          </div>

          <button type="button" className="mezon-search-trigger" onClick={openCommandPalette}>
            <Search className="h-4 w-4 shrink-0" />
            <span className="mezon-search-trigger__label">Поиск раздела</span>
            <kbd className="mezon-kbd">{isMac ? "⌘" : "Ctrl"} K</kbd>
          </button>

          <div className="mezon-top-bar__cluster">
            <span className="mezon-top-bar__date">{todayLabel}</span>
            <Link to="/lms" className="mezon-top-bar__link" title="Открыть школьную LMS">
              <GraduationCap className="h-4 w-4" />
              <span>Школьная LMS</span>
            </Link>
          </div>
        </header>

        <main className="mezon-main">
          <Toaster position="top-right" closeButton />
          <div className="mezon-main-inner macos-animate-fade-in">
            <ErrorBoundary resetKey={location.pathname}>
              <Outlet />
            </ErrorBoundary>
          </div>
        </main>
      </div>
    </div>
  );
}
