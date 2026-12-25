"use client";

import { useState, type ReactElement, type ReactNode } from "react";
import {
  ArrowLeft,
  BookOpen,
  LayoutDashboard,
  Menu,
  PanelLeft,
  type LucideIcon,
} from "lucide-react";
import type { AppLinkProps } from "@/shared/navigation/app-link";
import { Breadcrumbs, type BreadcrumbItem } from "@/shared/components/navigation/Breadcrumbs";
import { Modal } from "@/shared/components/Modal";

export type DashboardNavEntry = {
  href: string;
  label: string;
  icon?: LucideIcon;
};

type DashboardShellProps = {
  productName: string;
  pathname: string;
  navItems: DashboardNavEntry[];
  Link: (props: AppLinkProps) => ReactElement;
  notifications?: ReactNode;
  account?: ReactNode;
  children: ReactNode;
};

const overview: DashboardNavEntry = {
  href: "/dashboard",
  label: "Overview",
  icon: LayoutDashboard,
};

function buildCrumbs(pathname: string, current?: DashboardNavEntry): BreadcrumbItem[] {
  const crumbs: BreadcrumbItem[] = [{ label: overview.label, href: overview.href }];
  if (current) {
    crumbs.push({ label: current.label, href: current.href });
    const action = pathname.slice(current.href.length).split("/").filter(Boolean).at(-1);
    if (action) {
      crumbs.push({ label: action === "create" ? "New" : action === "edit" ? "Edit" : "Details" });
    }
  }
  return crumbs;
}

export function DashboardShell({
  productName,
  pathname,
  navItems,
  Link,
  notifications,
  account,
  children,
}: DashboardShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const closeMenu = () => setMobileOpen(false);
  const current = navItems.find(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`),
  );
  const activeHref = current?.href ?? pathname;

  const nav = (
    <>
      <Link href="/dashboard" className="ui-sidebar-brand" onClick={closeMenu}>
        <span className="ui-brand-mark" aria-hidden="true">
          {productName.charAt(0)}
        </span>
        <span className="ui-side-label">{productName}</span>
      </Link>
      <nav className="ui-side-nav" aria-label="Dashboard">
        {[overview, ...navItems].map((item) => {
          const Icon = item.icon ?? BookOpen;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`ui-side-link${item.href === activeHref ? " is-active" : ""}`}
              onClick={closeMenu}
            >
              <Icon size={18} aria-label={collapsed ? item.label : undefined} />
              <span className="ui-side-label">{item.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="ui-side-foot">
        <Link href="/" className="ui-side-link" onClick={closeMenu}>
          <ArrowLeft
            className="ui-flip"
            size={18}
            aria-label={collapsed ? "Back to site" : undefined}
          />
          <span className="ui-side-label">Back to site</span>
        </Link>
      </div>
    </>
  );

  return (
    <div className="ui-dash">
      <a className="ui-skip" href="#content">
        Skip to content
      </a>
      <aside className={`ui-sidebar${collapsed ? " is-collapsed" : ""}`}>{nav}</aside>
      <Modal open={mobileOpen} onClose={closeMenu} className="ui-drawer" label="Navigation">
        {nav}
      </Modal>

      <div className="ui-dash-main">
        <header className="ui-topbar">
          <button
            type="button"
            className="ui-icon-btn ui-top-mobile"
            aria-label="Open navigation"
            onClick={() => setMobileOpen(true)}
          >
            <Menu size={20} />
          </button>
          <button
            type="button"
            className="ui-icon-btn ui-top-desktop"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => setCollapsed((value) => !value)}
          >
            <PanelLeft className="ui-flip" size={18} />
          </button>
          <Breadcrumbs Link={Link} items={buildCrumbs(pathname, current)} />
          <div className="ui-top-actions">
            {notifications}
            {account ?? (
              <Link href="/login" className="ui-btn ui-btn-ghost">
                Sign in
              </Link>
            )}
          </div>
        </header>
        <main id="content" className="ui-dash-content" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
