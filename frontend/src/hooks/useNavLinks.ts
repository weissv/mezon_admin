// src/hooks/useNavLinks.ts
// Разделы, доступные текущему пользователю (общая логика для сайдбара и быстрого поиска)
import { useMemo } from "react";
import { useAuth } from "./useAuth";
import { usePermissions } from "../contexts/PermissionsContext";
import { getLinksWithPermissions, FULL_ACCESS_ROLES, groupModuleLinks, type ModuleLink } from "../lib/modules";
import type { UserRole } from "../types/auth";

export function useNavLinks() {
  const { user } = useAuth();
  const { permissions, isLoading } = usePermissions();
  const role = (user?.role || "TEACHER") as UserRole;

  const links = useMemo<ModuleLink[]>(() => {
    const isClassTeacher = (user?.employee?.classGroups?.length ?? 0) > 0;
    const isTeacher = user?.role === "TEACHER";

    // Разрешённые модули с учётом статуса классного руководителя
    const effectiveModules = [...(permissions?.modules || [])];
    if (isTeacher) {
      if (isClassTeacher && !effectiveModules.includes("children")) {
        effectiveModules.push("children");
      } else if (!isClassTeacher) {
        const idx = effectiveModules.indexOf("children");
        if (idx !== -1) effectiveModules.splice(idx, 1);
      }
    }

    const rawLinks = getLinksWithPermissions(
      role,
      effectiveModules,
      permissions?.isFullAccess || FULL_ACCESS_ROLES.includes(role),
      user?.email
    );

    return rawLinks.map((link) => {
      if (link.path === "/children" && isTeacher && isClassTeacher) {
        const primaryClassName = user?.employee?.classGroups?.[0]?.name;
        return {
          ...link,
          label: primaryClassName ? `Мой класс (${primaryClassName})` : "Мой класс",
        };
      }
      return link;
    });
  }, [permissions, role, user]);

  const groups = useMemo(() => groupModuleLinks(links), [links]);

  return { links, groups, role, permissionsLoading: isLoading };
}
