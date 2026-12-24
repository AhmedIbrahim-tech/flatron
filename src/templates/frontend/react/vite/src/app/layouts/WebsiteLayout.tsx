import { Outlet, useLocation } from "react-router-dom";
import { SiteHeader } from "@/shared/components/navigation/SiteHeader";
import { SiteFooter } from "@/shared/components/navigation/SiteFooter";
import { AppLink } from "@/app/navigation/app-link";

export function WebsiteLayout() {
  const { pathname } = useLocation();

  return (
    <div className="ui-site">
      <SiteHeader productName="__DISPLAY_NAME__" Link={AppLink} pathname={pathname} />
      <main className="ui-site-main">
        <Outlet />
      </main>
      <SiteFooter productName="__DISPLAY_NAME__" Link={AppLink} />
    </div>
  );
}
