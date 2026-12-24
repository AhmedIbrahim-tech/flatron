import { Outlet, useLocation } from "react-router-dom";
import { DashboardShell } from "@/shared/components/navigation/DashboardShell";
import { generatedDashboardNav } from "@/navigation/generated-dashboard-nav";
import { AppLink } from "@/app/navigation/app-link";

export function DashboardLayout() {
  const location = useLocation();

  return (
    <DashboardShell
      productName="__DISPLAY_NAME__"
      pathname={location.pathname}
      navItems={generatedDashboardNav}
      Link={AppLink}
    >
      <Outlet />
    </DashboardShell>
  );
}
