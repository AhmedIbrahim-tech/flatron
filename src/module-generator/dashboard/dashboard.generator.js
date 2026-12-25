import {
  finalizePlan,
  modulePaths,
  isReact,
  isAngular,
} from '../modules-orchestrator-helpers.js';

export function planDashboardModule(config) {
  const paths = modulePaths(config.manifest);
  const files = [];

  if (isReact(config)) {
    const shared = (...segments) =>
      paths.client('shared', 'components', 'dashboard', ...segments);

    files.push({
      relativePath: shared('PageHeader.tsx'),
      writeMode: 'ifMissing',
      contents: `import type { ReactNode } from "react";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="ui-page-header">
      <div>
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {actions}
    </header>
  );
}
`,
    });

    files.push({
      relativePath: shared('EmptyState.tsx'),
      writeMode: 'ifMissing',
      contents: `export function EmptyState({ message }: { message: string }) {
  return (
    <div className="ui-empty">
      <p>{message}</p>
    </div>
  );
}
`,
    });

    files.push({
      relativePath: shared('LoadingSkeleton.tsx'),
      writeMode: 'ifMissing',
      contents: `export function LoadingSkeleton() {
  return <p className="ui-loading" role="status">Loading…</p>;
}
`,
    });

    files.push({
      relativePath: shared('ErrorState.tsx'),
      writeMode: 'ifMissing',
      contents: `export function ErrorState({ message }: { message: string }) {
  return (
    <p className="ui-alert" role="alert">
      {message}
    </p>
  );
}
`,
    });

    files.push({
      relativePath: shared('StatusBadge.tsx'),
      writeMode: 'ifMissing',
      contents: `export function StatusBadge({ label, tone = "neutral" }: { label: string; tone?: "neutral" | "success" | "danger" }) {
  const tones = {
    neutral: "ui-tag",
    success: "ui-tag-ok",
    danger: "ui-tag-danger",
  };
  return <span className={tones[tone]}>{label}</span>;
}
`,
    });

    files.push({
      relativePath: paths.client('navigation', 'generated-dashboard-widgets.ts'),
      writeMode: 'ifMissing',
      contents: `export type DashboardWidget = {
  id: string;
  title: string;
  group: "Overview" | "Content" | "Management" | "System";
  href?: string;
};

export const generatedDashboardWidgets: DashboardWidget[] = [];
`,
    });

    files.push({
      relativePath: paths.client('app', 'pages', 'DashboardOverviewPage.tsx'),
      writeMode: 'ifMissing',
      contents: `"use client";

import { generatedDashboardWidgets } from "@/navigation/generated-dashboard-widgets";
import { PageHeader } from "@/shared/components/dashboard/PageHeader";
import { EmptyState } from "@/shared/components/dashboard/EmptyState";

export default function DashboardOverviewPage() {
  return (
    <div className="ui-page">
      <PageHeader title="Overview" />
      {generatedDashboardWidgets.length === 0 ? (
        <EmptyState message="No dashboard widgets yet." />
      ) : (
        <ul className="ui-index ui-index-columns">
          {generatedDashboardWidgets.map((widget) => (
            <li key={widget.id}>
              <a href={widget.href}>
                <span>{widget.title}</span>
                <span className="ui-note">{widget.group}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
`,
    });
  }

  if (isAngular(config)) {
    files.push({
      relativePath: paths.client(
        'app',
        'shared',
        'components',
        'dashboard',
        'page-header.component.ts',
      ),
      writeMode: 'ifMissing',
      contents: `import { Component, Input } from "@angular/core";

@Component({
  selector: "app-page-header",
  standalone: true,
  template: \`
    <header class="ui-page-header">
      <div>
        <h1>{{ title }}</h1>
        @if (description) {
          <p>{{ description }}</p>
        }
      </div>
    </header>
  \`,
})
export class PageHeaderComponent {
  @Input({ required: true }) title = "";
  @Input() description = "";
}
`,
    });
  }

  return finalizePlan({
    id: 'dashboard',
    requires: [],
    files,
    registryUpdates: [],
    registrations: [],
    packages: {},
    notes: ['Dashboard widgets registry starts empty — no fake numbers.'],
  });
}
