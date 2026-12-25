import type { LucideIcon } from "lucide-react";
import { Boxes } from "lucide-react";

export type DashboardNavItem = {
  labelKey: string;
  label: string;
  href: string;
  icon: LucideIcon;
};

export const generatedDashboardNav: DashboardNavItem[] = [
  {
    labelKey: "nav.category",
    label: "Categories",
    href: "/dashboard/category",
    icon: Boxes,
  },
];
