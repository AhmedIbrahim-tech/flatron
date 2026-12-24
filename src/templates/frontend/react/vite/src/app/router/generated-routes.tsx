import type { RouteObject } from "react-router-dom";
import CategoriesPage from "@/modules/category/pages/CategoriesPage";
import CreateCategoryPage from "@/modules/category/pages/CreateCategoryPage";
import CategoryDetailsRoutePage from "@/app/pages/CategoryDetailsRoutePage";
import EditCategoryRoutePage from "@/app/pages/EditCategoryRoutePage";

export const generatedWebsiteRoutes: RouteObject[] = [
  { path: "/categories", element: <CategoriesPage /> },
];

export const generatedDashboardRoutes: RouteObject[] = [
  { path: "/dashboard/category", element: <CategoriesPage /> },
  { path: "/dashboard/category/create", element: <CreateCategoryPage /> },
  { path: "/dashboard/category/:id/edit", element: <EditCategoryRoutePage /> },
  { path: "/dashboard/category/:id", element: <CategoryDetailsRoutePage /> },
];
