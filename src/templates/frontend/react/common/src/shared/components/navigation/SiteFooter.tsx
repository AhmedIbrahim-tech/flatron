"use client";

import type { ReactElement } from "react";
import { generatedPublicNav } from "@/navigation/generated-public-nav";
import type { AppLinkProps } from "@/shared/navigation/app-link";

type SiteFooterProps = {
  productName: string;
  Link: (props: AppLinkProps) => ReactElement;
};

export function SiteFooter({ productName, Link }: SiteFooterProps) {
  const links = [
    ...generatedPublicNav,
    { href: "/login", label: "Sign in" },
    { href: "/register", label: "Create account" },
  ];

  return (
    <footer className="ui-footer">
      <div className="ui-footer-inner">
        <p>
          © {new Date().getFullYear()} {productName}
        </p>
        <ul className="ui-footer-links">
          {links.map(({ href, label }) => (
            <li key={href}>
              <Link href={href}>{label}</Link>
            </li>
          ))}
        </ul>
      </div>
    </footer>
  );
}
