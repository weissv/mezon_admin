// src/components/SideNav.tsx
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import clsx from "clsx";
import { ArrowUpRight, LogOut, Send, X } from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { useNavLinks } from "../hooks/useNavLinks";
import { getModuleIcon } from "../lib/moduleIcons";
import { ROLE_LABELS } from "../types/auth";
import { useApplicantsBadge, useLeadsBadge, useTasksBadge } from "../hooks/useLeadsBadge";
import { TelegramSettingsModal } from "./telegram/TelegramSettingsModal";

const getInitials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "?";

interface SideNavProps {
  /** Свёрнутый режим (только иконки) на десктопе */
  collapsed?: boolean;
}

export default function SideNav({ collapsed = false }: SideNavProps) {
  const { user, logout } = useAuth();
  const { groups: groupedLinks, links, role, permissionsLoading } = useNavLinks();
  const newLeads = useLeadsBadge(links.some((link) => link.path === "/leads"));
  const awaitingResults = useApplicantsBadge(links.some((link) => link.path === "/applicants"));
  const tasksWaiting = useTasksBadge(links.some((link) => link.path === "/tasks"));
  const [telegramOpen, setTelegramOpen] = useState(false);
  const loc = useLocation();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [logoClicks, setLogoClicks] = useState(0);
  const [isLogoSpinning, setIsLogoSpinning] = useState(false);
  const clickTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const userName = user?.employee
    ? [user.employee.firstName, user.employee.lastName].filter(Boolean).join(" ")
    : user?.email ?? "Пользователь";

  const closeMobileMenu = () => setIsMobileMenuOpen(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    (window as any).toggleMobileMenu = () => setIsMobileMenuOpen((prev) => !prev);
    return () => { delete (window as any).toggleMobileMenu; };
  }, []);

  // Закрываем мобильное меню при смене маршрута
  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [loc.pathname]);

  useEffect(() => {
    return () => { if (clickTimeoutRef.current) clearTimeout(clickTimeoutRef.current); };
  }, []);

  const handleLogoClick = (e: React.MouseEvent) => {
    e.preventDefault();
    const newCount = logoClicks + 1;
    setLogoClicks(newCount);
    if (clickTimeoutRef.current) clearTimeout(clickTimeoutRef.current);
    clickTimeoutRef.current = setTimeout(() => setLogoClicks(0), 2000);
    if (newCount === 10) {
      setIsLogoSpinning(true);
      setLogoClicks(0);
      setTimeout(() => setIsLogoSpinning(false), 1000);
    }
  };

  return (
    <>
      {isMobileMenuOpen && (
        <div className="mezon-mobile-overlay" onClick={closeMobileMenu} />
      )}

      <aside
        className={clsx(
          "mezon-sidenav",
          isMobileMenuOpen && "mezon-sidenav--mobile-open",
          collapsed && "mezon-sidenav--collapsed"
        )}
        aria-label="Основная навигация"
      >
        <div className="mezon-sidenav__brand">
          <span className="mezon-sidenav__mark" aria-hidden="true">M</span>
          <img
            src="/logo.png"
            alt="Mezon"
            onClick={handleLogoClick}
            className={clsx(isLogoSpinning && "animate-spin-flip")}
            style={{ transformStyle: "preserve-3d" }}
          />
          <button
            className="mezon-mobile-close"
            onClick={closeMobileMenu}
            aria-label="Закрыть меню"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="mezon-sidenav__nav">
          {groupedLinks.map((group) => (
            <div key={group.id} className="mezon-nav-group">
              <p className="mezon-nav-label">{group.label}</p>
              {group.links.map((l) => {
                const Icon = getModuleIcon(l.path);
                const isActive = loc.pathname === l.path || loc.pathname.startsWith(`${l.path}/`);

                if (l.isExternal) {
                  return (
                    <a key={l.path} href={l.path} className="mezon-nav-link" onClick={closeMobileMenu} title={collapsed ? l.label : undefined}>
                      <Icon className="mezon-nav-link__icon" strokeWidth={1.8} />
                      <span className="mezon-nav-link__label">{l.label}</span>
                      <ArrowUpRight className="mezon-nav-link__external" />
                    </a>
                  );
                }

                return (
                  <Link
                    key={l.path}
                    to={l.path}
                    className={clsx("mezon-nav-link", isActive && "mezon-nav-link--active")}
                    aria-current={isActive ? "page" : undefined}
                    title={collapsed ? l.label : undefined}
                    onClick={closeMobileMenu}
                  >
                    <Icon className="mezon-nav-link__icon" strokeWidth={isActive ? 2.1 : 1.8} />
                    <span className="mezon-nav-link__label">{l.label}</span>
                    {l.path === "/leads" && newLeads > 0 && (
                      <span
                        className="mezon-nav-badge"
                        aria-label={`${newLeads} новых`}
                        title={`Новых заявок: ${newLeads}`}
                      >
                        {newLeads > 99 ? "99+" : newLeads}
                      </span>
                    )}
                    {l.path === "/tasks" && tasksWaiting > 0 && (
                      <span className="mezon-nav-badge" aria-label={`${tasksWaiting} ждут вас`} title={`Подтвердить, доделать или принять: ${tasksWaiting}`}>
                        {tasksWaiting > 99 ? "99+" : tasksWaiting}
                      </span>
                    )}
                    {l.path === "/applicants" && awaitingResults > 0 && (
                      <span
                        className="mezon-nav-badge"
                        aria-label={`${awaitingResults} ждут внимания`}
                        title={`Новые соискатели и встречи без итога: ${awaitingResults}`}
                      >
                        {awaitingResults > 99 ? "99+" : awaitingResults}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="mezon-sidenav__footer">
          <div className="mezon-user">
            <span className="mezon-user__avatar" aria-hidden="true" title={collapsed ? userName : undefined}>{getInitials(userName)}</span>
            <span className="mezon-user__meta">
              <span className="mezon-user__name" title={userName}>{userName}</span>
              <span className="mezon-user__role">
                {ROLE_LABELS[role] ?? role}
                {permissionsLoading ? " · загрузка прав…" : ""}
              </span>
            </span>
            <button
              type="button"
              className="mezon-icon-btn"
              onClick={() => setTelegramOpen(true)}
              aria-label="Telegram-уведомления"
              title="Telegram-уведомления"
            >
              <Send className="h-4 w-4" />
            </button>
            <button
              type="button"
              className="mezon-icon-btn"
              onClick={logout}
              aria-label="Выйти"
              title="Выйти"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>
      <TelegramSettingsModal isOpen={telegramOpen} onClose={() => setTelegramOpen(false)} />
    </>
  );
}
