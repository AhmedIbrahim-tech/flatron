"use client";

import { ArrowRight } from "lucide-react";
import type { ReactElement } from "react";
import { generatedDashboardNav } from "@/navigation/generated-dashboard-nav";
import { PageHeader } from "@/shared/components/common/PageHeader";
import { EmptyState } from "@/shared/components/empty-state/EmptyState";
import type { AppLinkProps } from "@/shared/navigation/app-link";

type DashboardHomeProps = {
  productName: string;
  Link: (props: AppLinkProps) => ReactElement;
};

export function DashboardHome({ productName, Link }: DashboardHomeProps) {
  return (
    <div className="ui-page">
      <PageHeader title="Overview" description={`Everything you can manage in ${productName}.`} />
      {generatedDashboardNav.length === 0 ? (
        <EmptyState
          title="Nothing to manage yet"
          description="Generate a feature and it will be listed here."
        />
      ) : (
        <ul className="ui-index ui-index-columns">
          {generatedDashboardNav.map(({ href, label, icon: Icon }) => (
            <li key={href}>
              <Link href={href}>
                <Icon size={18} aria-hidden="true" />
                <span>{label}</span>
                <ArrowRight className="ui-flip" size={16} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
