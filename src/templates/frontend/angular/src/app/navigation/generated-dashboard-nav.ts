export interface DashboardNavItem {
  labelKey: string;
  label: string;
  path: string;
}

export const generatedDashboardNav: DashboardNavItem[] = [
  {
    labelKey: "nav.category",
    label: "Categories",
    path: "/dashboard/category",
  },
];
