import type { LucideIcon } from "lucide-react";

type StatCardProps = {
  label: string;
  value: string;
  hint?: string;
  icon?: LucideIcon;
};

export function StatCard({ label, value, hint, icon: Icon }: StatCardProps) {
  return (
    <dl className="ui-stat">
      <dt>
        {Icon ? <Icon size={16} aria-hidden="true" /> : null}
        {label}
      </dt>
      <dd>{value}</dd>
      {hint ? <dd className="ui-note">{hint}</dd> : null}
    </dl>
  );
}
