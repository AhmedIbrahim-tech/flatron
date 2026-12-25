"use client";

import { useState, type ReactElement } from "react";
import { Menu, X } from "lucide-react";
import { generatedPublicNav } from "@/navigation/generated-public-nav";
import type { AppLinkProps } from "@/shared/navigation/app-link";

type SiteHeaderProps = {
  productName: string;
  Link: (props: AppLinkProps) => ReactElement;
  pathname?: string;
};

export function SiteHeader({ productName, Link, pathname = "/" }: SiteHeaderProps) {
  const [open, setOpen] = useState(false);

  const close = () => setOpen(false);
  const links = [...generatedPublicNav, { href: "/dashboard", label: "Dashboard" }].map(
    ({ href, label }) => (
      <Link
        key={href}
        href={href}
        className={`ui-nav-link${pathname === href || pathname.startsWith(`${href}/`) ? " is-active" : ""}`}
        onClick={close}
      >
        {label}
      </Link>
    ),
  );
  const signIn = (
    <Link href="/login" className="ui-btn ui-btn-ghost" onClick={close}>
      Sign in
    </Link>
  );

  return (
    <header className="ui-nav">
      <div className="ui-nav-inner">
        <Link href="/" className="ui-brand" onClick={close}>
          {productName}
        </Link>
        <nav className="ui-nav-links" aria-label="Primary">
          {links}
        </nav>
        <div className="ui-nav-actions">{signIn}</div>
        <button
          type="button"
          className="ui-menu-btn"
          aria-expanded={open}
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>
      <nav className={`ui-mobile-panel${open ? " is-open" : ""}`} aria-label="Menu">
        {links}
        {signIn}
      </nav>
    </header>
  );
}
