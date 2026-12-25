import type { ReactElement } from "react";
import type { AppLinkProps } from "@/shared/navigation/app-link";

export type BreadcrumbItem = {
  label: string;
  href?: string;
};

type BreadcrumbsProps = {
  items: BreadcrumbItem[];
  Link?: (props: AppLinkProps) => ReactElement;
};

export function Breadcrumbs({ items, Link }: BreadcrumbsProps) {
  return (
    <nav className="ui-crumbs" aria-label="Breadcrumb">
      <ol>
        {items.map((item, index) => (
          <li key={item.href ?? item.label}>
            {item.href && Link && index < items.length - 1 ? (
              <Link href={item.href}>{item.label}</Link>
            ) : (
              <span aria-current="page">{item.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
